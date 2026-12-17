import { sql } from "kysely";
import type { ShowTracklistEntry } from "../../../db/types.js";
import type { MixcloudCloudcastDetails } from "../../../mixcloud/index.js";
import {
	decodeMixcloudEntry,
	MIXCLOUD_PARSER_VERSION,
	type MixcloudParserResult,
} from "../../../utils/index.js";
import { isShowTracklistEntry } from "../../../utils/show-tracklist.js";
import type { TypedDatabase } from "../types.js";
import type { MixcloudCloudcast, MixcloudCloudcasts } from "./types.js";

const parserSuggestions = (parsed: MixcloudParserResult | undefined) =>
	parsed === undefined
		? {
				derived_title: null,
				derived_date: null,
				decoded_djs: null,
				parser_version: MIXCLOUD_PARSER_VERSION,
				parser_key: null,
				date_source: null,
			}
		: {
				derived_title: parsed.derived_title,
				derived_date: parsed.derived_date,
				decoded_djs: parsed.decoded_djs,
				parser_version: parsed.parser_version,
				parser_key: parsed.parser_key,
				date_source: parsed.date_source,
			};

const sourceTags = (entry: MixcloudCloudcast) =>
	[
		...new Map(
			entry.tags.map(({ key, name, url }) => [key, { key, name, url }]),
		).values(),
	].sort((a, b) => a.key.localeCompare(b.key));

/** Persist one validated cloudcast using the caller's database or transaction. */
export const persistMixcloudEntry = async (
	database: TypedDatabase,
	entry: MixcloudCloudcast,
	parserResults?: ReadonlyMap<string, MixcloudParserResult | undefined>,
): Promise<void> => {
	const parsed = parserResults
		? parserResults.get(entry.key)
		: decodeMixcloudEntry(entry);

	await database
		.insertInto("mixcloud_import")
		.values({
			...parserSuggestions(parsed),
			key: entry.key,
			url: entry.url,
			name: entry.name,
			created_time: new Date(entry.created_time),
			duration: entry.audio_length,
			image_small: entry.pictures.large,
			image_large: entry.pictures["1024wx1024h"],
			mixcloud_tags: JSON.stringify(sourceTags(entry)),
		})
		.onConflict((conflict) =>
			conflict.column("key").doUpdateSet((eb) => ({
				derived_title: eb.ref("excluded.derived_title"),
				derived_date: eb.ref("excluded.derived_date"),
				decoded_djs: eb.ref("excluded.decoded_djs"),
				parser_version: eb.ref("excluded.parser_version"),
				parser_key: eb.ref("excluded.parser_key"),
				date_source: eb.ref("excluded.date_source"),
				url: eb.ref("excluded.url"),
				name: eb.ref("excluded.name"),
				created_time: eb.ref("excluded.created_time"),
				duration: eb.ref("excluded.duration"),
				image_small: eb.ref("excluded.image_small"),
				image_large: eb.ref("excluded.image_large"),
				mixcloud_tags: eb.ref("excluded.mixcloud_tags"),
				// Compare against the current row atomically; never clear a pending review.
				data_changed: sql<boolean>`mixcloud_import.data_changed OR (
					mixcloud_import.show_id IS NOT NULL AND (
						ROW(mixcloud_import.url, mixcloud_import.name,
							mixcloud_import.created_time, mixcloud_import.duration,
							mixcloud_import.image_small, mixcloud_import.image_large)
						IS DISTINCT FROM
						ROW(excluded.url, excluded.name, excluded.created_time,
							excluded.duration, excluded.image_small, excluded.image_large)
						OR mixcloud_import.mixcloud_tags IS DISTINCT FROM excluded.mixcloud_tags
					)
				)`,
			})),
		)
		.execute();
};

export const getMixcloudTracklist = (entry: MixcloudCloudcastDetails) => {
	const sections = entry.sections?.map(
		(section): ShowTracklistEntry =>
			section.section_type === "chapter"
				? { chapter: section.chapter, start_time: section.start_time }
				: {
						artist: section.track.artist.name,
						song: section.track.name,
						start_time: section.start_time,
					},
	);
	return sections?.every(isShowTracklistEntry) ? sections : undefined;
};

/** Update a locked linked source with a validated individual response. */
export const persistMixcloudDetails = async (
	database: TypedDatabase,
	entry: MixcloudCloudcastDetails,
) => {
	const tracklist = getMixcloudTracklist(entry);
	const { description } = entry;
	await persistMixcloudEntry(database, entry);
	const encoded =
		tracklist === undefined ? undefined : JSON.stringify(tracklist);
	const saved = await database
		.updateTable("mixcloud_import")
		.where("key", "=", entry.key)
		.set((eb) => ({
			...(description === undefined ? {} : { remote_description: description }),
			...(encoded === undefined ? {} : { remote_tracklist: encoded }),
			data_changed: eb
				.or([
					eb("data_changed", "=", true),
					eb.fn.coalesce(
						eb("remote_description", "!=", description ?? null),
						eb.val(false),
					),
					eb.fn.coalesce(
						eb(
							"remote_tracklist",
							"!=",
							eb.cast<ShowTracklistEntry[] | null>(
								eb.val(encoded ?? null),
								"jsonb",
							),
						),
						eb.val(false),
					),
				])
				.$castTo<boolean>(),
		}))
		.returning(["id", "data_changed"])
		.executeTakeFirstOrThrow();
	return {
		importId: saved.id,
		dataChanged: saved.data_changed,
		...(description === undefined ? {} : { description }),
		...(tracklist === undefined ? {} : { tracklist }),
	};
};

/** Persist only the fields confirmed by outbound readback, leaving review flags intact. */
export const persistConfirmedMixcloudFields = async (
	database: TypedDatabase,
	entry: MixcloudCloudcastDetails,
	baseline: { id: number; created_time: Date | null },
	fields: readonly ("title" | "description" | "tags" | "tracklist")[],
) => {
	if (fields.length === 0) {
		return;
	}
	const tracklist = fields.includes("tracklist")
		? getMixcloudTracklist(entry)
		: undefined;
	await database
		.updateTable("mixcloud_import")
		.where("id", "=", baseline.id)
		.set({
			...(fields.includes("title")
				? {
						name: entry.name,
						...parserSuggestions(
							decodeMixcloudEntry({
								...entry,
								created_time:
									baseline.created_time?.toISOString() ?? entry.created_time,
							}),
						),
					}
				: {}),
			...(fields.includes("description") && entry.description !== undefined
				? { remote_description: entry.description }
				: {}),
			...(fields.includes("tags")
				? { mixcloud_tags: JSON.stringify(sourceTags(entry)) }
				: {}),
			...(tracklist === undefined
				? {}
				: { remote_tracklist: JSON.stringify(tracklist) }),
		})
		.execute();
};

/** Atomically refresh source metadata without modifying approved archive records. */
export const persistMixcloud = async (
	database: TypedDatabase,
	source: MixcloudCloudcasts,
	logger?: FastifyBaseLogger,
	parserResults?: ReadonlyMap<string, MixcloudParserResult | undefined>,
): Promise<void> => {
	await database.transaction().execute(async (transaction) => {
		let processed = 0;
		for (const entry of source.data) {
			try {
				await persistMixcloudEntry(transaction, entry, parserResults);
			} catch (error) {
				logger?.error(
					{ err: error, key: entry.key, processed, total: source.data.length },
					`[Mixcloud Refresh] record save failed -- key: ${entry.key}, processed: ${processed}/${source.data.length}; rolling back refresh`,
				);
				throw error;
			}
			processed++;
			if (processed % 100 === 0 || processed === source.data.length)
				logger?.info(
					{ processed, total: source.data.length },
					`[Mixcloud Refresh] saving progress -- ${processed}/${source.data.length} records (transaction not yet committed)`,
				);
		}
		await transaction
			.insertInto("mixcloud_refresh_state")
			.values({ id: 1, refreshed_at: sql<Date>`clock_timestamp()` })
			.onConflict((c) =>
				c
					.column("id")
					.doUpdateSet({ refreshed_at: sql<Date>`clock_timestamp()` }),
			)
			.execute();
	});
};

import type { FastifyBaseLogger } from "fastify";

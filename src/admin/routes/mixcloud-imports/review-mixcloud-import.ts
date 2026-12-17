import { isDeepStrictEqual } from "node:util";
import { mixcloudReviewSource } from "../../../utils/index.js";
import { normalizeCreateShowRequest } from "../shows/normalize-create-show-request.js";
import { saveShowInTransaction } from "../shows/save-show.js";
import type { TypedDatabase } from "../types.js";
import type { ReviewMixcloudImportRequest } from "./types.js";

/** Serializes review with refresh and commits the Show and its review flag together. */
export const reviewMixcloudImport = async (
	database: TypedDatabase,
	request: ReviewMixcloudImportRequest,
) =>
	database.transaction().execute(async (transaction) => {
		const row = await transaction
			.selectFrom("mixcloud_import")
			.selectAll()
			.where("id", "=", request.id)
			.forUpdate()
			.executeTakeFirst();
		if (!row || row.show_id === null) return undefined;
		const source = mixcloudReviewSource({
			key: row.key,
			show_id: row.show_id,
			url: row.url ?? undefined,
			name: row.name ?? undefined,
			remote_description: row.remote_description ?? undefined,
			remote_tracklist: row.remote_tracklist ?? undefined,
			created_time: row.created_time?.toISOString(),
			duration: row.duration ?? undefined,
			image_small: row.image_small ?? undefined,
			image_large: row.image_large ?? undefined,
			mixcloud_tags: row.mixcloud_tags ?? undefined,
			derived_title: row.derived_title ?? undefined,
			derived_date: row.derived_date?.toISOString(),
			decoded_djs: row.decoded_djs ?? undefined,
			parser_version: row.parser_version ?? undefined,
			parser_key: row.parser_key ?? undefined,
			date_source: row.date_source ?? undefined,
		});
		if (
			!row.data_changed ||
			!isDeepStrictEqual(source, mixcloudReviewSource(request.source))
		) {
			throw new Error(
				"Mixcloud source changed or was already reviewed. Reload the page before trying again.",
			);
		}
		const normalized = normalizeCreateShowRequest(request.show);
		// Review owns source-backed fields; archive description and tracklist stay intact.
		delete normalized.description;
		const show = await saveShowInTransaction(
			transaction,
			normalized,
			row.show_id,
		);
		if (!show) throw new Error("Linked Show not found");
		await transaction
			.updateTable("mixcloud_import")
			.set({ data_changed: false })
			.where("id", "=", row.id)
			.executeTakeFirstOrThrow();
		return { id: row.id, show };
	});

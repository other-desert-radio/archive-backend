import type { FastifyBaseLogger } from "fastify";
import type { Selectable } from "kysely";
import { isMatching } from "ts-pattern";
import type { Database } from "../../../db/types.js";
import {
	type CloudcastTagChange,
	MixcloudClientError,
} from "../../../mixcloud/index.js";
import { isDatabaseId } from "../../../utils/index.js";
import type { TypedDatabase } from "../types.js";
import { loadTagDeleteImpact } from "./delete-impact.js";
import {
	normalizeModifyTagRequest,
	TagEditValidationError,
} from "./normalize-modify-tag-request.js";
import {
	type SyncShowTagChangeParams,
	syncShowTagChange,
} from "./sync-show-tag-change.js";
import type {
	ConfirmedTagRenameTarget,
	TagSyncFailure,
} from "./tag-sync-types.js";
import type { ModifyTagRequest, TagDeleteImpact } from "./types.js";

export type CoordinateTagRenameParams = {
	database: TypedDatabase;
	client?: SyncShowTagChangeParams["client"] | undefined;
	token?: string | undefined;
	logger: FastifyBaseLogger;
	request: Exclude<ModifyTagRequest, { edit_type: "review" }>;
	action: "sync" | "rename_anyway";
	/** Only server-verified successes bound to the old identity AND this proposed edit may be reused. */
	confirmed?: readonly ConfirmedTagRenameTarget[] | undefined;
	confirmedForTag?: CloudcastTagChange["tag"] | undefined;
};

export type CoordinateTagRenameResult =
	| { status: "saved"; tag: Selectable<Database["tags"]> }
	| { status: "not_found" }
	| { status: "duplicate" }
	| { status: "stale" }
	| {
			status: "needs_attention";
			/** Keep the pre-rename identity available while the archive tag remains unchanged. */
			tag: CloudcastTagChange["tag"] & { id: number };
			confirmed: ConfirmedTagRenameTarget[];
			failures: TagSyncFailure[];
	  };

/** Coordinates tag-list edits on existing Mixcloud Shows and the archive tag rename.
 * For example, Dub → Dubwise replaces that name in each linked Show's tag list;
 * it does not delete/recreate Shows or rename a global Mixcloud tag.
 * Validate the complete proposed edit before provider access, using the old tag identity for matching.
 * Save the new tag name and other submitted metadata in our database after all Shows succeed,
 * or after Rename anyway, which validates and saves locally without provider access.
 * Partial failure retains the local tag unchanged; confirmed remote edits remain visible.
 * Recheck tag identity and Show assignments before saving; preserve archive assignments.
 */
export const coordinateTagRename = async ({
	database,
	client,
	token,
	logger,
	request,
	action,
	confirmed = [],
	confirmedForTag,
}: CoordinateTagRenameParams): Promise<CoordinateTagRenameResult> => {
	// STEP 1: Normalize and validate the submitted metadata before any remote requests.
	const tagId = request.id;
	logger.info({ tagId, action }, `[Tag Rename] started -- tag: ${tagId}`);
	if (!isDatabaseId(tagId)) {
		return { status: "not_found" };
	}
	const normalized = normalizeModifyTagRequest(request);
	if (normalized.edit_type === "review") {
		throw new TagEditValidationError("Tag rename requires a metadata edit");
	}
	const { values } = normalized;
	// STEP 2: Capture the old tag identity for remote matching and reject retries for a changed tag.
	const tag = await database
		.selectFrom("tags")
		.select(["id", "title", "mixcloud_key"])
		.where("id", "=", tagId)
		.executeTakeFirst();
	if (!tag) {
		return { status: "not_found" };
	}
	const oldIdentity = {
		title: tag.title,
		...(tag.mixcloud_key === null ? {} : { mixcloud_key: tag.mixcloud_key }),
	};
	if (
		confirmedForTag &&
		(confirmedForTag.title !== tag.title ||
			confirmedForTag.mixcloud_key !== oldIdentity.mixcloud_key)
	) {
		logger.warn(
			{ tagId },
			`[Tag Rename] retry identity changed -- tag: ${tagId}`,
		);
		return { status: "stale" };
	}
	// STEP 3: Reject duplicate names now; recheck before commit in case another editor claims the name.
	const hasDuplicate = async (db: TypedDatabase) => {
		if (values.title === undefined) {
			return false;
		}
		const title = values.title.toLowerCase();
		const others = await db
			.selectFrom("tags")
			.select("title")
			.where("id", "!=", tagId)
			.execute();
		return others.some((other) => other.title.trim().toLowerCase() === title);
	};
	if (await hasDuplicate(database)) {
		logger.warn(
			{ tagId },
			`[Tag Rename] duplicate title rejected before sync -- tag: ${tagId}`,
		);
		return { status: "duplicate" };
	}
	const title = values.title;
	// STEP 4: Prepare per-Show outcomes; color/no-op edits and Rename anyway skip remote work.
	const needsSync =
		action === "sync" && title !== undefined && title !== tag.title;
	const successes = new Map(
		(confirmedForTag ? confirmed : []).map((target) => [target.showId, target]),
	);
	const failures = new Map<number, TagSyncFailure>();
	type Show = TagDeleteImpact["shows"][number];
	const failureFor = (
		show: Show,
		reason: TagSyncFailure["reason"],
	): TagSyncFailure => ({
		showId: show.id,
		title: show.title,
		url: `https://www.mixcloud.com${show.mixcloud_key}`,
		reason,
	});
	let openingShows: Show[] = [];
	// STEP 5: Sync existing linked Shows sequentially, skipping confirmed links and stopping on rate limits.
	if (needsSync) {
		const impact = await loadTagDeleteImpact(database, tagId);
		if (!impact) {
			return { status: "not_found" };
		}
		openingShows = impact.shows;
		logger.info(
			{ tagId, shows: openingShows.length },
			`[Tag Rename] targets resolved -- tag: ${tagId}`,
		);
		let rateLimited = false;
		for (const show of openingShows) {
			const cloudcastKey = show.mixcloud_key;
			if (
				cloudcastKey === undefined ||
				successes.get(show.id)?.cloudcastKey === cloudcastKey
			) {
				continue;
			}
			successes.delete(show.id);
			if (rateLimited || !client || !token) {
				failures.set(
					show.id,
					failureFor(show, rateLimited ? "pending" : "unavailable"),
				);
				continue;
			}
			try {
				const result = await syncShowTagChange({
					database,
					client,
					token,
					logger,
					showId: show.id,
					cloudcastKey,
					change: { operation: "rename", tag: oldIdentity, new_title: title },
				});
				if (isMatching({ status: "confirmed" }, result)) {
					const matches = result.cloudcast.tags.filter(
						({ name }) =>
							name.trim().toLowerCase() === title.trim().toLowerCase(),
					);
					const renamedTag = matches.length === 1 ? matches[0] : undefined;
					successes.set(show.id, {
						showId: show.id,
						cloudcastKey,
						...(renamedTag
							? { renamedTag: { key: renamedTag.key, url: renamedTag.url } }
							: {}),
					});
					logger.info(
						{
							tagId,
							showId: show.id,
							cloudcastKey,
							...(result.skipped ? { reason: result.skipped } : {}),
						},
						result.skipped
							? `[Tag Rename] remote tag absent; Show unchanged -- tag: ${tagId}, Show: ${show.id}`
							: `[Tag Rename] Show sync confirmed -- tag: ${tagId}, Show: ${show.id}`,
					);
					continue;
				}
				if (
					isMatching(
						{ status: "failed", outcome: { reason: "rate_limited" } },
						result,
					)
				) {
					rateLimited = true;
					failures.set(show.id, {
						...failureFor(show, "rate_limited"),
						...(result.outcome.retryAfter === undefined
							? {}
							: { retryAfter: result.outcome.retryAfter }),
					});
				} else {
					failures.set(show.id, failureFor(show, result.status));
				}
			} catch (error) {
				// Provider errors can contain credentials; return only safe per-Show outcomes.
				rateLimited =
					error instanceof MixcloudClientError &&
					isMatching({ providerStatus: 429 }, error);
				failures.set(
					show.id,
					failureFor(show, rateLimited ? "rate_limited" : "failed"),
				);
				logger.warn(
					{
						tagId,
						showId: show.id,
						errorName: error instanceof Error ? error.name : "Unknown",
					},
					`[Tag Rename] Show sync failed -- tag: ${tagId}, Show: ${show.id}`,
				);
			}
		}
	}
	// STEP 6: Lock and recheck the tag identity and proposed name after remote work.
	const result = await database
		.transaction()
		.execute(async (transaction): Promise<CoordinateTagRenameResult> => {
			// Tag writes take the publication lock first; use the same order to avoid deadlocks.
			await transaction
				.selectFrom("archive_publication_state")
				.select("id")
				.where("id", "=", 1)
				.forUpdate()
				.executeTakeFirstOrThrow();
			const currentTag = await transaction
				.selectFrom("tags")
				.select(["id", "title", "mixcloud_key"])
				.where("id", "=", tagId)
				.forUpdate()
				.executeTakeFirst();
			if (!currentTag) {
				return { status: "not_found" };
			}
			if (
				currentTag.title !== tag.title ||
				currentTag.mixcloud_key !== tag.mixcloud_key
			) {
				return { status: "stale" };
			}
			if (await hasDuplicate(transaction)) {
				return { status: "duplicate" };
			}
			const currentConfirmed: ConfirmedTagRenameTarget[] = [];
			if (needsSync) {
				// STEP 7: Recheck locked assignments; new or relinked Shows need sync before the local rename.
				const shows = await transaction
					.selectFrom("shows")
					.innerJoin("show_tags", "show_tags.show_id", "shows.id")
					.select("shows.id")
					.where("show_tags.tag_id", "=", tagId)
					.orderBy("shows.id")
					.forUpdate("shows")
					.execute();
				if (shows.length > 0) {
					await transaction
						.selectFrom("mixcloud_import")
						.select("id")
						.where(
							"show_id",
							"in",
							shows.map(({ id }) => id),
						)
						.orderBy("id")
						.forUpdate()
						.execute();
				}
				const current = await loadTagDeleteImpact(transaction, tagId);
				if (!current) {
					return { status: "not_found" };
				}
				const currentFailures: TagSyncFailure[] = [];
				for (const show of current.shows) {
					if (show.mixcloud_key === undefined) {
						continue;
					}
					const success = successes.get(show.id);
					if (success?.cloudcastKey === show.mixcloud_key) {
						currentConfirmed.push(success);
					} else {
						const sameLink =
							openingShows.find(({ id }) => id === show.id)?.mixcloud_key ===
							show.mixcloud_key;
						currentFailures.push(
							(sameLink ? failures.get(show.id) : undefined) ??
								failureFor(show, "pending"),
						);
					}
				}
				if (currentFailures.length > 0) {
					return {
						status: "needs_attention",
						tag: { id: tagId, ...oldIdentity },
						confirmed: currentConfirmed,
						failures: currentFailures,
					};
				}
			}
			// Confirmed provider identity overrides submitted metadata, including an unchanged old key.
			let renamedTag = currentConfirmed[0]?.renamedTag;
			if (
				!currentConfirmed.every(
					(target) =>
						target.renamedTag?.key === renamedTag?.key &&
						target.renamedTag?.url === renamedTag?.url,
				)
			) {
				renamedTag = undefined;
			}
			if (renamedTag) {
				const owner = await transaction
					.selectFrom("tags")
					.select("id")
					.where("mixcloud_key", "=", renamedTag.key)
					.where("id", "!=", tagId)
					.executeTakeFirst();
				if (owner) {
					renamedTag = undefined;
				}
			}
			// STEP 8: Save the title and reconciled identity together; never retain a stale key after sync.
			const saved = await transaction
				.updateTable("tags")
				.set({
					...values,
					...(needsSync && currentConfirmed.length > 0
						? {
								mixcloud_key: renamedTag?.key ?? null,
								mixcloud_url: renamedTag?.url ?? null,
							}
						: {}),
				})
				.where("id", "=", tagId)
				.returningAll()
				.executeTakeFirstOrThrow();
			return { status: "saved", tag: saved };
		});
	// STEP 9: Log the final outcome and return any failed Shows for the later retry UI.
	logger[result.status === "saved" ? "info" : "warn"](
		{ tagId, status: result.status },
		`[Tag Rename] ${result.status} -- tag: ${tagId}`,
	);
	return result;
};

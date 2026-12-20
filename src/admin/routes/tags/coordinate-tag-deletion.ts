import type { FastifyBaseLogger } from "fastify";
import { isMatching, match } from "ts-pattern";
import { MixcloudClientError } from "../../../mixcloud/index.js";
import { isDatabaseId } from "../../../utils/index.js";
import type { TypedDatabase } from "../types.js";
import { loadTagDeleteImpact } from "./delete-impact.js";
import {
	type SyncShowTagChangeParams,
	syncShowTagChange,
} from "./sync-show-tag-change.js";
import type { TagDeleteImpact } from "./types.js";

export type ConfirmedTagDeletionTarget = {
	showId: number;
	cloudcastKey: string;
};

export type TagDeletionFailure = {
	showId: number;
	title: string;
	url: string;
	reason:
		| "failed"
		| "unconfirmed"
		| "stale"
		| "pending"
		| "unavailable"
		| "rate_limited";
	retryAfter?: string;
};

export type CoordinateTagDeletionParams = {
	database: TypedDatabase;
	client?: SyncShowTagChangeParams["client"] | undefined;
	token?: string | undefined;
	logger: FastifyBaseLogger;
	tagId: number;
	action: "sync" | "delete_anyway";
	/** Server-verified successes bound to this tag's identity; never raw browser input. */
	confirmed?: readonly ConfirmedTagDeletionTarget[] | undefined;
	confirmedForTag?:
		| { title: string; mixcloud_key?: string | undefined }
		| undefined;
};

export type CoordinateTagDeletionResult =
	| { status: "deleted"; id: number }
	| { status: "not_found" }
	| {
			status: "needs_attention";
			tag: { id: number; title: string; mixcloud_key?: string };
			confirmed: ConfirmedTagDeletionTarget[];
			failures: TagDeletionFailure[];
	  };

/** Coordinates best-effort remote edits before local deletion.
 * Per-Show errors become safe outcomes; local database failures propagate.
 * Delete anyway bypasses remote reads and writes, including on retries.
 */
export const coordinateTagDeletion = async ({
	database,
	client,
	token,
	logger,
	tagId,
	action,
	confirmed = [],
	confirmedForTag,
}: CoordinateTagDeletionParams): Promise<CoordinateTagDeletionResult> => {
	const logContext = { tagId };
	logger.info(
		{ tagId, action, priorConfirmed: confirmed.length },
		`[Tag Deletion] started -- tag: ${tagId}`,
	);
	if (!isDatabaseId(tagId)) {
		logger.warn(
			logContext,
			`[Tag Deletion] rejected -- tag ID out of range -- tag: ${logContext.tagId}`,
		);
		return { status: "not_found" };
	}
	// delete even if the mixcloud syncing failed
	if (action === "delete_anyway") {
		const removed = await database
			.deleteFrom("tags")
			.where("id", "=", tagId)
			.returning("id")
			.executeTakeFirst();
		if (removed) {
			logger.info(
				{ tagId },
				`[Tag Deletion] deleted locally without Mixcloud requests -- tag: ${tagId}`,
			);
		} else {
			logger.warn(
				{ tagId },
				`[Tag Deletion] tag not found for local deletion -- tag: ${tagId}`,
			);
		}
		return removed
			? { status: "deleted", id: removed.id }
			: { status: "not_found" };
	}

	// else, handle the propgation
	const tag = await database
		.selectFrom("tags")
		.select(["id", "title", "mixcloud_key"])
		.where("id", "=", tagId)
		.executeTakeFirst();
	if (!tag) {
		logger.warn({ tagId }, `[Tag Deletion] tag not found -- tag: ${tagId}`);
		return { status: "not_found" };
	}
	const impact = await loadTagDeleteImpact(database, tagId);
	if (!impact) {
		logger.warn(
			{ tagId },
			`[Tag Deletion] impact could not be loaded; deletion could not continue -- tag: ${tagId}`,
		);
		return { status: "not_found" };
	}
	logger.info(
		{
			tagId,
			shows: impact.shows.length,
			linkedShows: impact.shows.filter(
				(show) => show.mixcloud_key !== undefined,
			).length,
		},
		`[Tag Deletion] targets resolved -- tag: ${tagId}`,
	);
	const sameRetryTag =
		confirmedForTag === undefined ||
		(confirmedForTag.title === tag.title &&
			confirmedForTag.mixcloud_key === (tag.mixcloud_key ?? undefined));
	const successes = new Map(
		(sameRetryTag ? confirmed : []).map((target) => [
			target.showId,
			target.cloudcastKey,
		]),
	);
	const failures = new Map<number, TagDeletionFailure>();
	const failureFor = (
		show: TagDeleteImpact["shows"][number],
		reason: TagDeletionFailure["reason"],
	): TagDeletionFailure => ({
		showId: show.id,
		title: show.title,
		url: `https://www.mixcloud.com${show.mixcloud_key}`,
		reason,
	});
	let rateLimited = false;
	for (const show of impact.shows) {
		const cloudcastKey = show.mixcloud_key;
		if (cloudcastKey === undefined || successes.get(show.id) === cloudcastKey) {
			logger.debug(
				{
					tagId,
					showId: show.id,
					reason: cloudcastKey === undefined ? "unlinked" : "already_confirmed",
				},
				`[Tag Deletion] Show sync skipped -- tag: ${tagId}, Show: ${show.id}`,
			);
			continue;
		}
		successes.delete(show.id);
		if (rateLimited || !client || !token) {
			logger.debug(
				{
					tagId,
					showId: show.id,
					reason: rateLimited ? "pending" : "unavailable",
				},
				`[Tag Deletion] Show sync deferred -- tag: ${tagId}, Show: ${show.id}`,
			);
			failures.set(
				show.id,
				failureFor(show, rateLimited ? "pending" : "unavailable"),
			);
			continue;
		}
		try {
			logger.debug(
				{ tagId, showId: show.id },
				`[Tag Deletion] Show sync started -- tag: ${tagId}, Show: ${show.id}`,
			);
			const result = await syncShowTagChange({
				database,
				logger,
				client,
				token,
				showId: show.id,
				cloudcastKey,
				change: {
					operation: "delete",
					tag: {
						title: tag.title,
						...(tag.mixcloud_key === null
							? {}
							: { mixcloud_key: tag.mixcloud_key }),
					},
				},
			});
			if (isMatching({ status: "confirmed" }, result)) {
				logger.info(
					{ tagId, showId: show.id },
					`[Tag Deletion] Show sync confirmed -- tag: ${tagId}, Show: ${show.id}`,
				);
				successes.set(show.id, cloudcastKey);
				continue;
			}
			const failure = match(result)
				.with(
					{ status: "failed", outcome: { reason: "rate_limited" } },
					({ outcome }) => {
						rateLimited = true;
						return {
							...failureFor(show, "rate_limited"),
							...(outcome.retryAfter === undefined
								? {}
								: { retryAfter: outcome.retryAfter }),
						};
					},
				)
				.otherwise(({ status }) => failureFor(show, status));
			failures.set(show.id, failure);
			logger.warn(
				{
					tagId,
					showId: show.id,
					reason: failure.reason,
					retryAfter: failure.retryAfter,
				},
				`[Tag Deletion] Show sync needs attention -- tag: ${tagId}, Show: ${show.id}`,
			);
		} catch (error) {
			if (
				error instanceof MixcloudClientError &&
				isMatching({ providerStatus: 429 }, error)
			) {
				rateLimited = true;
				logger.warn(
					{ tagId, showId: show.id, providerStatus: 429 },
					`[Tag Deletion] rate limited during read; stopping provider requests -- tag: ${tagId}, Show: ${show.id}`,
				);
				failures.set(show.id, failureFor(show, "rate_limited"));
				continue;
			}
			// Provider errors may include private details; never return them to the editor.
			logger.warn(
				{
					tagId,
					showId: show.id,
					errorName: error instanceof Error ? error.name : "Unknown",
				},
				`[Tag Deletion] Show sync failed -- tag: ${tagId}, Show: ${show.id}`,
			);
			failures.set(show.id, failureFor(show, "failed"));
		}
	}
	logger.debug(
		{ tagId },
		`[Tag Deletion] rechecking current assignments -- tag: ${tagId}`,
	);
	const result = await database
		.transaction()
		.execute(async (transaction): Promise<CoordinateTagDeletionResult> => {
			// Match the tag write trigger's publication-first lock order.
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
				logger.warn(
					{ tagId },
					`[Tag Deletion] tag disappeared before assignment recheck -- tag: ${tagId}`,
				);
				return { status: "not_found" };
			}
			if (
				currentTag.title !== tag.title ||
				currentTag.mixcloud_key !== tag.mixcloud_key
			) {
				logger.warn(
					{ tagId },
					`[Tag Deletion] tag identity changed; retry required -- tag: ${tagId}`,
				);
				throw new Error("Tag identity changed during deletion; retry");
			}
			// Parent locks prevent new assignments or imports while existing links are rechecked.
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
				logger.warn(
					{ tagId },
					`[Tag Deletion] impact could not be rechecked; deletion could not continue -- tag: ${tagId}`,
				);
				return { status: "not_found" };
			}
			const currentConfirmed: ConfirmedTagDeletionTarget[] = [];
			const currentFailures: TagDeletionFailure[] = [];
			for (const show of current.shows) {
				if (show.mixcloud_key === undefined) {
					continue;
				}
				if (successes.get(show.id) === show.mixcloud_key) {
					currentConfirmed.push({
						showId: show.id,
						cloudcastKey: show.mixcloud_key,
					});
				} else {
					const previousKey = impact.shows.find(
						({ id }) => id === show.id,
					)?.mixcloud_key;
					const failure =
						previousKey === show.mixcloud_key
							? failures.get(show.id)
							: undefined;
					if (!failure) {
						logger.info(
							{ tagId, showId: show.id },
							`[Tag Deletion] new or changed target requires sync -- tag: ${tagId}, Show: ${show.id}`,
						);
					}
					currentFailures.push(failure ?? failureFor(show, "pending"));
				}
			}
			if (currentFailures.length > 0) {
				return {
					status: "needs_attention",
					tag: {
						id: tag.id,
						title: tag.title,
						...(tag.mixcloud_key === null
							? {}
							: { mixcloud_key: tag.mixcloud_key }),
					},
					confirmed: currentConfirmed,
					failures: currentFailures,
				};
			}
			await transaction
				.deleteFrom("tags")
				.where("id", "=", tagId)
				.executeTakeFirst();
			return { status: "deleted", id: tagId };
		});
	if (isMatching({ status: "deleted" }, result)) {
		logger.info(
			{ tagId },
			`[Tag Deletion] deleted after assignment recheck -- tag: ${tagId}`,
		);
	} else if (isMatching({ status: "needs_attention" }, result)) {
		logger.warn(
			{
				tagId,
				confirmed: result.confirmed.length,
				remaining: result.failures.length,
			},
			`[Tag Deletion] archive tag retained; remote sync needs attention -- tag: ${tagId}`,
		);
	}
	return result;
};

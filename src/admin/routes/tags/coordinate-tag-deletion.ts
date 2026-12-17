import type { FastifyBaseLogger } from "fastify";
import { isMatching, match } from "ts-pattern";
import { MixcloudClientError } from "../../../mixcloud/index.js";
import { isDatabaseId } from "../../../utils/index.js";
import type { TypedDatabase } from "../types.js";
import { loadTagDeleteImpact } from "./delete-impact.js";
import {
	type SyncShowTagDeletionParams,
	syncShowTagDeletion,
} from "./sync-show-tag-deletion.js";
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
	client?: SyncShowTagDeletionParams["client"];
	token?: string;
	logger: FastifyBaseLogger;
	tagId: number;
	action: "sync" | "delete_anyway";
	/** Server-verified successes bound to this tag's identity; never raw browser input. */
	confirmed?: readonly ConfirmedTagDeletionTarget[];
};

export type CoordinateTagDeletionResult =
	| { status: "deleted"; id: number }
	| { status: "not_found" }
	| {
			status: "needs_attention";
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
}: CoordinateTagDeletionParams): Promise<CoordinateTagDeletionResult> => {
	if (!isDatabaseId(tagId)) {
		return { status: "not_found" };
	}
	// delete even if the mixcloud syncing failed
	if (action === "delete_anyway") {
		const removed = await database
			.deleteFrom("tags")
			.where("id", "=", tagId)
			.returning("id")
			.executeTakeFirst();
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
		return { status: "not_found" };
	}
	const impact = await loadTagDeleteImpact(database, tagId);
	if (!impact) {
		logger.warn(
			{ tagId },
			"[Tag Deletion] impact could not be loaded; deletion could not continue",
		);
		return { status: "not_found" };
	}
	const successes = new Map(
		confirmed.map((target) => [target.showId, target.cloudcastKey]),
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
			const result = await syncShowTagDeletion({
				database,
				client,
				token,
				showId: show.id,
				cloudcastKey,
				tag: {
					title: tag.title,
					...(tag.mixcloud_key === null
						? {}
						: { mixcloud_key: tag.mixcloud_key }),
				},
			});
			if (isMatching({ status: "confirmed" }, result)) {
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
		} catch (error) {
			if (
				error instanceof MixcloudClientError &&
				isMatching({ providerStatus: 429 }, error)
			) {
				rateLimited = true;
				failures.set(show.id, failureFor(show, "rate_limited"));
				continue;
			}
			// Provider errors may include private details; never return them to the editor.
			logger.warn(
				{
					showId: show.id,
					errorName: error instanceof Error ? error.name : "Unknown",
				},
				"[Tag Deletion] Show sync failed",
			);
			failures.set(show.id, failureFor(show, "failed"));
		}
	}
	return database.transaction().execute(async (transaction) => {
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
				"[Tag Deletion] impact could not be rechecked; deletion could not continue",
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
					previousKey === show.mixcloud_key ? failures.get(show.id) : undefined;
				currentFailures.push(failure ?? failureFor(show, "pending"));
			}
		}
		if (currentFailures.length > 0) {
			return {
				status: "needs_attention",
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
};

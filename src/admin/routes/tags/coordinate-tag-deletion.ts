import type { FastifyBaseLogger } from "fastify";
import type { TypedDatabase } from "../types.js";
import type { SyncShowTagDeletionParams } from "./sync-show-tag-deletion.js";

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
export const coordinateTagDeletion = async (
	_params: CoordinateTagDeletionParams,
): Promise<CoordinateTagDeletionResult> => {
	// TODO: Resolve current tag identity and linked targets on the server.
	// TODO: Sync sequentially, reuse verified successes, and stop on rate limits.
	// TODO: Recheck assignments under lock before deleting the tag locally.
	throw new Error("Not implemented: coordinateTagDeletion");
};

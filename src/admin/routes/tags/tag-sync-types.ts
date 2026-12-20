/** A confirmed remote edit belongs to both the archive Show and its current provider link. */
export type ConfirmedTagSyncTarget = {
	showId: number;
	cloudcastKey: string;
};

/** Safe per-Show details shared by deletion and rename retries and failure dialogs. */
export type TagSyncFailure = {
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

/** Rename retries retain the provider identity observed in the confirmed readback. */
export type ConfirmedTagRenameTarget = ConfirmedTagSyncTarget & {
	renamedTag?: { key: string; url: string } | undefined;
};

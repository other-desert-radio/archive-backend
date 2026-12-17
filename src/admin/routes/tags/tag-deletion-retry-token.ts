import type { ConfirmedTagDeletionTarget } from "./coordinate-tag-deletion.js";

export type TagDeletionRetryState = {
	userId: string;
	tag: { id: number; title: string; mixcloud_key?: string };
	confirmed: ConfirmedTagDeletionTarget[];
	expiresAt: number;
};

/** Signs user-bound successes for this tag identity; expires after 15 minutes. */
export const signTagDeletionRetry = (_params: {
	state: Omit<TagDeletionRetryState, "expiresAt">;
	secret: string;
}): string => {
	throw new Error("Not implemented: signTagDeletionRetry");
};

/** Validates signature and payload; the route checks owner, tag identity and expiry. */
export const readTagDeletionRetry = (_params: {
	token: string;
	secret: string;
}): TagDeletionRetryState | undefined => {
	throw new Error("Not implemented: readTagDeletionRetry");
};

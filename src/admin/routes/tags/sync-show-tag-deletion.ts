import type {
	CloudcastTagChange,
	ModifyCloudcastTagParams,
	ModifyCloudcastTagResult,
} from "../../../mixcloud/index.js";
import type { TypedDatabase } from "../types.js";

export type SyncShowTagDeletionParams = {
	database: TypedDatabase;
	operation: ModifyCloudcastTagParams["operation"];
	token: string;
	showId: number;
	cloudcastKey: string;
	tag: CloudcastTagChange["tag"];
};

export type SyncShowTagDeletionResult =
	| ModifyCloudcastTagResult
	| { status: "stale" };

/** Verifies the import link, removes one remote tag, and reconciles confirmed tags.
 * Locks the import row in a transaction; never deletes archive assignments.
 * Read and database errors propagate, even when the remote edit already succeeded.
 */
export const syncShowTagDeletion = async (
	_params: SyncShowTagDeletionParams,
): Promise<SyncShowTagDeletionResult> => {
	// TODO: Verify exactly one linked import and its expected key under lock.
	// TODO: Capture the baseline, modifyCloudcastTag, then reconcile confirmed tags
	// using persistConfirmedMixcloudFields and the existing snapshot comparison.
	throw new Error("Not implemented: syncShowTagDeletion");
};

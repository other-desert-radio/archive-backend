import type { MixcloudClient } from "./client.js";
import type { MixcloudCloudcastDetails } from "./cloudcast.js";
import type { MixcloudEditResult } from "./edit.js";

export type CloudcastTagChange = {
	operation: "delete";
	tag: { title: string; mixcloud_key?: string };
};

export type ModifyCloudcastTagParams = {
	/** Mixcloud API methods used to read and edit the cloudcast. */
	operation: Pick<MixcloudClient, "getCloudcast" | "editCloudcast">;
	token: string;
	cloudcastKey: string;
	change: CloudcastTagChange;
};

export type ModifyCloudcastTagResult =
	| { status: "confirmed"; cloudcast: MixcloudCloudcastDetails }
	| { status: "unconfirmed" }
	| {
			status: "failed";
			outcome: Extract<MixcloudEditResult, { success: false }>;
	  };

/** Reads current tags, applies one change, and confirms the replacement by readback.
 * Provider read errors propagate; database reconciliation belongs to the caller.
 */
export const modifyCloudcastTag = async (
	_params: ModifyCloudcastTagParams,
): Promise<ModifyCloudcastTagResult> => {
	// TODO: Add rename when its matching and partial-failure behavior are defined.
	throw new Error("Not implemented: modifyCloudcastTag");
};

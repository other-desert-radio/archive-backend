import { isDeepStrictEqual } from "node:util";
import { isMatching, P } from "ts-pattern";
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

const normalizedName = (name: string) => name.trim().toLowerCase();
const tagNames = (tags: MixcloudCloudcastDetails["tags"]) =>
	tags.map(({ name }) => normalizedName(name)).sort();

/** Reads current tags, applies one change, and confirms the replacement by readback.
 * Read errors propagate; database reconciliation belongs to the caller.
 */
export const modifyCloudcastTag = async ({
	operation,
	token,
	cloudcastKey,
	change,
}: ModifyCloudcastTagParams): Promise<ModifyCloudcastTagResult> => {
	// TODO: Add rename when its matching and partial-failure behavior are defined.
	const before = await operation.getCloudcast(cloudcastKey, token);
	const { tag } = change;
	const matchesTarget = (remote: MixcloudCloudcastDetails["tags"][number]) => {
		if (tag.mixcloud_key !== undefined) {
			return remote.key === tag.mixcloud_key;
		}
		return normalizedName(remote.name) === normalizedName(tag.title);
	};
	const remaining = before.tags.filter((remote) => !matchesTarget(remote));
	if (remaining.length === before.tags.length) {
		return { status: "confirmed", cloudcast: before };
	}
	const outcome = await operation.editCloudcast(token, cloudcastKey, {
		tags: remaining.map(({ name }) => name),
	});
	if (isMatching({ success: false }, outcome)) {
		// A timeout or unexpected response can follow a successfully applied edit.
		const mayHaveApplied = isMatching(
			{ reason: P.union("timeout", "unexpected_response") },
			outcome,
		);
		if (!mayHaveApplied) {
			return { status: "failed", outcome };
		}
	}
	const readback = await operation.getCloudcast(cloudcastKey, token);
	const targetAbsent = !readback.tags.some(matchesTarget);
	const remainingTagsMatch = isDeepStrictEqual(
		tagNames(readback.tags),
		tagNames(remaining),
	);
	if (!targetAbsent || !remainingTagsMatch) {
		return { status: "unconfirmed" };
	}
	return { status: "confirmed", cloudcast: readback };
};

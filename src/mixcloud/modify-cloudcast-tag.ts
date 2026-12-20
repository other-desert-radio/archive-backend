import { isDeepStrictEqual } from "node:util";
import { isMatching, P } from "ts-pattern";
import type { MixcloudClient } from "./client.js";
import type { MixcloudCloudcastDetails } from "./cloudcast.js";
import type { MixcloudEditResult } from "./edit.js";

export type CloudcastTagChange =
	| {
			operation: "delete";
			tag: { title: string; mixcloud_key?: string };
	  }
	| {
			operation: "rename";
			tag: { title: string; mixcloud_key?: string };
			new_title: string;
	  };

export type ModifyCloudcastTagParams = {
	/** Mixcloud API methods used to read and edit the cloudcast. */
	client: Pick<MixcloudClient, "getCloudcast" | "editCloudcast">;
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
	client,
	token,
	cloudcastKey,
	change,
}: ModifyCloudcastTagParams): Promise<ModifyCloudcastTagResult> => {
	switch (change.operation) {
		case "rename":
			throw new Error("Tag rename is not implemented");
		case "delete":
			break;
	}
	const before = await client.getCloudcast(cloudcastKey, token);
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
	const outcome = await client.editCloudcast(token, cloudcastKey, {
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
	const readback = await client.getCloudcast(cloudcastKey, token);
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

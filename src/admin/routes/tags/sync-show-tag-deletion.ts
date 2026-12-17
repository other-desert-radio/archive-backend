import { isDeepStrictEqual } from "node:util";
import { isMatching } from "ts-pattern";
import {
	type CloudcastTagChange,
	type MixcloudCloudcastDetails,
	type ModifyCloudcastTagParams,
	type ModifyCloudcastTagResult,
	modifyCloudcastTag,
} from "../../../mixcloud/index.js";
import { persistConfirmedMixcloudFields } from "../mixcloud-imports/persist-mixcloud.js";
import type { TypedDatabase } from "../types.js";

export type SyncShowTagDeletionParams = {
	database: TypedDatabase;
	client: ModifyCloudcastTagParams["client"];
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
export const syncShowTagDeletion = async ({
	database,
	client,
	token,
	showId,
	cloudcastKey,
	tag,
}: SyncShowTagDeletionParams): Promise<SyncShowTagDeletionResult> =>
	database.transaction().execute(async (transaction) => {
		const links = await transaction
			.selectFrom("mixcloud_import")
			.select(["id", "key", "mixcloud_tags", "created_time"])
			.where("show_id", "=", showId)
			.orderBy("id")
			.limit(2)
			.forUpdate()
			.execute();
		const [baseline] = links;
		if (links.length !== 1 || baseline?.key !== cloudcastKey) {
			return { status: "stale" };
		}
		// Capture the operation's initial read without making another provider request.
		let observed: MixcloudCloudcastDetails | undefined;
		const result = await modifyCloudcastTag({
			client: {
				getCloudcast: async (key, accessToken) => {
					const cloudcast = await client.getCloudcast(key, accessToken);
					observed ??= cloudcast;
					return cloudcast;
				},
				editCloudcast: (accessToken, key, edit) =>
					client.editCloudcast(accessToken, key, edit),
			},
			token,
			cloudcastKey,
			change: { operation: "delete", tag },
		});
		if (isMatching({ status: "confirmed" }, result) && observed) {
			const names = (tags: { name: string }[]) =>
				[...new Set(tags.map(({ name }) => name.trim().toLowerCase()))].sort();
			const snapshotMatches =
				baseline.mixcloud_tags !== null &&
				isDeepStrictEqual(names(baseline.mixcloud_tags), names(observed.tags));
			await persistConfirmedMixcloudFields(
				transaction,
				result.cloudcast,
				baseline,
				snapshotMatches ? ["tags"] : [],
			);
		}
		return result;
	});

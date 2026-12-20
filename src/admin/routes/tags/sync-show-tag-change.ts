import { isDeepStrictEqual } from "node:util";
import type { FastifyBaseLogger } from "fastify";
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

export type SyncShowTagChangeParams = {
	database: TypedDatabase;
	logger: Pick<FastifyBaseLogger, "warn">;
	client: ModifyCloudcastTagParams["client"];
	token: string;
	showId: number;
	cloudcastKey: string;
	change: CloudcastTagChange;
};

export type SyncShowTagChangeResult =
	| ModifyCloudcastTagResult
	| { status: "stale" };

/** Verifies one Show's import link, applies a tag change, and reconciles confirmed tags.
 * Locks the import row in a transaction; never deletes archive assignments.
 * Read and database errors propagate, even when the remote edit already succeeded.
 */
export const syncShowTagChange = async ({
	database,
	logger,
	client,
	token,
	showId,
	cloudcastKey,
	change,
}: SyncShowTagChangeParams): Promise<SyncShowTagChangeResult> => {
	// Scaffold only: keep rename out of provider and database work until its reconciliation is verified.
	if (change.operation === "rename") {
		throw new Error("Show tag rename sync is not implemented");
	}
	return database.transaction().execute(async (transaction) => {
		const linkedImports = await transaction
			.selectFrom("mixcloud_import")
			.select(["id", "key", "mixcloud_tags", "created_time"])
			.where("show_id", "=", showId)
			.orderBy("id")
			.limit(2)
			.forUpdate()
			.execute();
		const [baseline] = linkedImports;
		// Two rows are enough to detect ambiguity; never edit a changed or non-unique Show link.
		if (linkedImports.length !== 1 || baseline?.key !== cloudcastKey) {
			if (linkedImports.length > 1) {
				logger.warn(
					{ showId, cloudcastKey, operation: change.operation },
					`[Tag Sync] ambiguous Mixcloud imports; Show sync skipped -- Show: ${showId}`,
				);
			}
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
			change,
		});
		if (isMatching({ status: "confirmed" }, result) && observed) {
			const names = (tags: { name: string }[]) =>
				[...new Set(tags.map(({ name }) => name.trim().toLowerCase()))].sort();
			// Only acknowledge our tag edit when the saved snapshot matched the opening remote list.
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
};

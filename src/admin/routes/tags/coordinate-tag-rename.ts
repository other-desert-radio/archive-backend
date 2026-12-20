import type { FastifyBaseLogger } from "fastify";
import type { Selectable } from "kysely";
import type { Database } from "../../../db/types.js";
import type { CloudcastTagChange } from "../../../mixcloud/index.js";
import type { TypedDatabase } from "../types.js";
import type { SyncShowTagChangeParams } from "./sync-show-tag-change.js";
import type {
	ConfirmedTagSyncTarget,
	TagSyncFailure,
} from "./tag-sync-types.js";
import type { ModifyTagRequest } from "./types.js";

export type CoordinateTagRenameParams = {
	database: TypedDatabase;
	client?: SyncShowTagChangeParams["client"] | undefined;
	token?: string | undefined;
	logger: FastifyBaseLogger;
	request: Exclude<ModifyTagRequest, { edit_type: "review" }>;
	action: "sync" | "rename_anyway";
	/** Only server-verified successes bound to the old identity AND this proposed edit may be reused. */
	confirmed?: readonly ConfirmedTagSyncTarget[] | undefined;
	confirmedForTag?: CloudcastTagChange["tag"] | undefined;
};

export type CoordinateTagRenameResult =
	| { status: "saved"; tag: Selectable<Database["tags"]> }
	| { status: "not_found" }
	| { status: "duplicate" }
	| { status: "stale" }
	| {
			status: "needs_attention";
			/** Keep the pre-rename identity available while the archive tag remains unchanged. */
			tag: CloudcastTagChange["tag"] & { id: number };
			confirmed: ConfirmedTagSyncTarget[];
			failures: TagSyncFailure[];
	  };

/** Coordinates tag-list edits on existing Mixcloud Shows and the archive tag rename.
 * For example, Dub → Dubwise replaces that name in each linked Show's tag list;
 * it does not delete/recreate Shows or rename a global Mixcloud tag.
 * Validate the complete proposed edit before provider access, using the old tag identity for matching.
 * Save the new tag name and other submitted metadata in our database after all Shows succeed,
 * or after Rename anyway, which validates and saves locally without provider access.
 * Partial failure retains the local tag unchanged; confirmed remote edits remain visible.
 * Recheck tag identity and Show assignments before saving; preserve archive assignments.
 */
export const coordinateTagRename = async (
	_params: CoordinateTagRenameParams,
): Promise<CoordinateTagRenameResult> => {
	throw new Error("Tag rename coordination is not implemented");
};

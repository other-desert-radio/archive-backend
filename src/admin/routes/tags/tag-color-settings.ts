import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../../db/types.js";
import type { TagColorRules } from "../../../utils/index.js";

export type TagColorSettings = TagColorRules & { updated_at: Date };

/** Load global settings using the caller's database or transaction context. */
export const loadTagColorSettings = async (
	_database: Kysely<Database> | Transaction<Database>,
): Promise<TagColorSettings> => {
	throw new Error("Not implemented: loadTagColorSettings");
};

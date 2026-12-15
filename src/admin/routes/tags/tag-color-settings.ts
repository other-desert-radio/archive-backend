import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../../db/types.js";
import type { TagColorRules } from "../../../utils/index.js";
import { prepareTagColorRules } from "./compile-color-rules.js";

export type TagColorSettings = TagColorRules & { updated_at: Date };

/** Load global settings using the caller's database or transaction context. */
export const loadTagColorSettings = async (
	database: Kysely<Database> | Transaction<Database>,
): Promise<TagColorSettings> => {
	const settings = await database
		.selectFrom("tag_color_settings")
		.select([
			"hue_ranges",
			"saturation_min",
			"saturation_max",
			"lightness_min",
			"lightness_max",
			"preferred_lightness",
			"brightness_min",
			"brightness_max",
			"updated_at",
		])
		.where("id", "=", 1)
		.executeTakeFirst();
	if (settings === undefined)
		throw new Error(
			"Tag color settings are missing; apply migration 0054 before automatic tag creation",
		);
	return {
		...(await prepareTagColorRules(settings)),
		updated_at: settings.updated_at,
	};
};

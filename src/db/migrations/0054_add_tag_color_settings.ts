/*
 * Planned tag_color_settings table (scaffolding; do not apply yet).
 * ┌──────────────────────┬──────────────────┬───────────────────────────────────┐
 * │ Column               │ SQL type         │ Constraints / purpose             │
 * ├──────────────────────┼──────────────────┼───────────────────────────────────┤
 * │ id                   │ integer          │ Primary key; singleton id = 1     │
 * │ hue_ranges           │ jsonb            │ Non-null allowed degree intervals │
 * │ saturation_min/max   │ double precision │ Non-null ordered percentages      │
 * │ lightness_min/max    │ double precision │ Non-null ordered percentages      │
 * │ preferred_lightness  │ double precision │ Non-null; within lightness limits │
 * │ brightness_min/max   │ double precision │ Non-null ordered HSV percentages  │
 * │ updated_at           │ timestamptz      │ Non-null; last settings save       │
 * └──────────────────────┴──────────────────┴───────────────────────────────────┘
 * Seed the agreed defaults without modifying tags. Rollback loses saved rules.
 */
import type { Kysely } from "kysely";
import type { Database } from "../types.js";

export async function up(_db: Kysely<Database>): Promise<void> {
	throw new Error("Not implemented: add tag_color_settings");
}

export async function down(_db: Kysely<Database>): Promise<void> {
	throw new Error("Not implemented: drop tag_color_settings");
}

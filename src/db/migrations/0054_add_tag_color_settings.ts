/*
 * tag_color_settings (new singleton table).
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
import { type Kysely, sql } from "kysely";
import type { Database } from "../types.js";

export async function up(db: Kysely<Database>): Promise<void> {
	await db.schema
		.createTable("tag_color_settings")
		.addColumn("id", "integer", (column) =>
			column.primaryKey().check(sql`id = 1`),
		)
		.addColumn("hue_ranges", "jsonb", (column) => column.notNull())
		.addColumn("saturation_min", "double precision", (column) =>
			column.notNull(),
		)
		.addColumn("saturation_max", "double precision", (column) =>
			column.notNull(),
		)
		.addColumn("lightness_min", "double precision", (column) =>
			column.notNull(),
		)
		.addColumn("lightness_max", "double precision", (column) =>
			column.notNull(),
		)
		.addColumn("preferred_lightness", "double precision", (column) =>
			column.notNull(),
		)
		.addColumn("brightness_min", "double precision", (column) =>
			column.notNull(),
		)
		.addColumn("brightness_max", "double precision", (column) =>
			column.notNull(),
		)
		.addColumn("updated_at", "timestamptz", (column) =>
			column.notNull().defaultTo(sql`CURRENT_TIMESTAMP`),
		)
		.addCheckConstraint(
			"tag_color_settings_hue_ranges",
			sql`jsonb_typeof(hue_ranges) = 'array' AND jsonb_array_length(hue_ranges) > 0`,
		)
		.addCheckConstraint(
			"tag_color_settings_saturation",
			sql`saturation_min BETWEEN 0 AND 100 AND saturation_max BETWEEN saturation_min AND 100`,
		)
		.addCheckConstraint(
			"tag_color_settings_lightness",
			sql`lightness_min BETWEEN 0 AND 100 AND lightness_max BETWEEN lightness_min AND 100 AND preferred_lightness BETWEEN lightness_min AND lightness_max`,
		)
		.addCheckConstraint(
			"tag_color_settings_brightness",
			sql`brightness_min BETWEEN 0 AND 100 AND brightness_max BETWEEN brightness_min AND 100`,
		)
		.execute();
	await db
		.insertInto("tag_color_settings")
		.values({
			id: 1,
			hue_ranges: JSON.stringify([
				[0, 52],
				[100, 359],
			]),
			saturation_min: 90,
			saturation_max: 100,
			lightness_min: 50,
			lightness_max: 68,
			preferred_lightness: 67,
			brightness_min: 95,
			brightness_max: 100,
		})
		.execute();
}

export async function down(db: Kysely<Database>): Promise<void> {
	await db.schema.dropTable("tag_color_settings").execute();
}

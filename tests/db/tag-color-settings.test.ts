import { expect, test } from "bun:test";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { loadTagColorSettings } from "../../src/admin/routes/tags/tag-color-settings.js";
import { createTag } from "../../src/admin/routes/tags/tag-service.js";
import {
	down,
	up,
} from "../../src/db/migrations/0054_add_tag_color_settings.js";
import type { Database } from "../../src/db/types.js";
import { tagColorSettings } from "../fixtures/tag-color-settings.js";

const databaseUrl = process.env.TAG_COLOR_SETTINGS_TEST_DATABASE_URL;

test.skipIf(!databaseUrl)(
	"tag color settings seed, constraints, creation integration, and rollback",
	async () => {
		const schema = `tag_colors_${crypto.randomUUID().replaceAll("-", "")}`;
		const db = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		try {
			await sql`CREATE SCHEMA ${sql.id(schema)}`.execute(db);
			await sql`CREATE TABLE tags (id serial PRIMARY KEY, "createdAt" timestamptz NOT NULL DEFAULT now(), title text NOT NULL, color text NOT NULL, reviewed boolean NOT NULL DEFAULT false, mixcloud_key text, mixcloud_url text)`.execute(
				db,
			);
			await sql`CREATE UNIQUE INDEX tags_normalized_title_unique ON tags (lower(title))`.execute(
				db,
			);
			const original = await createTag(db, {
				title: "Existing",
				color: "#123456",
			});
			await db.transaction().execute(up);
			const settings = await loadTagColorSettings(db);
			expect(settings).toEqual({
				...tagColorSettings,
				updated_at: expect.any(Date),
			});
			expect(
				await db.selectFrom("tag_color_settings").selectAll().execute(),
			).toHaveLength(1);
			expect(await createTag(db, { title: "EXISTING" })).toEqual(original);

			for (const changes of [
				{ id: 2 },
				{ saturation_min: -1 },
				{ saturation_max: 101 },
				{ saturation_min: 100, saturation_max: 90 },
				{ lightness_min: 69 },
				{ lightness_max: 101 },
				{ preferred_lightness: 49 },
				{ brightness_min: 101 },
				{ brightness_max: 94 },
				{ brightness_min: Number.NaN },
				{ hue_ranges: "[]" },
				{ hue_ranges: "{}" },
			])
				await expect(
					db
						.updateTable("tag_color_settings")
						.set(changes)
						.where("id", "=", 1)
						.execute(),
				).rejects.toThrow();
			await expect(
				db
					.insertInto("tag_color_settings")
					.values({
						id: 1,
						hue_ranges: JSON.stringify(settings.hue_ranges),
						saturation_min: 90,
						saturation_max: 100,
						lightness_min: 50,
						lightness_max: 68,
						preferred_lightness: 67,
						brightness_min: 95,
						brightness_max: 100,
					})
					.execute(),
			).rejects.toThrow();

			await db
				.updateTable("tag_color_settings")
				.set({
					hue_ranges: JSON.stringify([[240, 240]]),
					saturation_min: 100,
					saturation_max: 100,
					lightness_min: 50,
					lightness_max: 50,
					preferred_lightness: 50,
					brightness_min: 100,
					brightness_max: 100,
					updated_at: new Date(),
				})
				.where("id", "=", 1)
				.execute();
			expect(await createTag(db, { title: "Automatic" })).toMatchObject({
				color: "#0000ff",
				reviewed: false,
			});
			expect(
				await createTag(db, { title: "Explicit", color: "#abcdef" }),
			).toMatchObject({ color: "#abcdef", reviewed: true });

			// Direct JSON writes still pass through full rules validation when read.
			await db
				.updateTable("tag_color_settings")
				.set({ hue_ranges: JSON.stringify([[400, 401]]) })
				.where("id", "=", 1)
				.execute();
			await expect(
				createTag(db, { title: "Invalid settings" }),
			).rejects.toThrow("hue intervals");
			expect(await db.selectFrom("tags").select("id").execute()).toHaveLength(
				3,
			);

			await db.deleteFrom("tag_color_settings").execute();
			await expect(loadTagColorSettings(db)).rejects.toThrow(
				"settings are missing",
			);
			expect(await createTag(db, { title: "EXISTING" })).toEqual(original);
			expect(
				await createTag(db, { title: "No settings needed", color: "#ffffff" }),
			).toMatchObject({ color: "#ffffff" });
			await expect(createTag(db, { title: "Needs settings" })).rejects.toThrow(
				"settings are missing",
			);

			const beforeRollback = await db
				.selectFrom("tags")
				.selectAll()
				.orderBy("id")
				.execute();
			await db.transaction().execute(down);
			expect(
				await db.selectFrom("tags").selectAll().orderBy("id").execute(),
			).toEqual(beforeRollback);
			await db.transaction().execute(up);
			expect(await loadTagColorSettings(db)).toEqual({
				...tagColorSettings,
				updated_at: expect.any(Date),
			});
		} finally {
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(db);
			await db.destroy();
		}
	},
);

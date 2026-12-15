import { expect, test } from "bun:test";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { createBulkTagEdits } from "../../src/admin/routes/tags/bulk-tag-edit.js";
import { up } from "../../src/db/migrations/0054_add_tag_color_settings.js";
import type { Database } from "../../src/db/types.js";

const databaseUrl = process.env.TAG_COLOR_SETTINGS_TEST_DATABASE_URL;
test.skipIf(!databaseUrl)(
	"bulk preview uses PostgreSQL lowercase and leaves tags/settings unchanged",
	async () => {
		const schema = `bulk_tags_${crypto.randomUUID().replaceAll("-", "")}`;
		const db = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const service = createBulkTagEdits(db);
		try {
			await sql`CREATE SCHEMA ${sql.id(schema)}`.execute(db);
			await sql`CREATE TABLE tags (id serial PRIMARY KEY, "createdAt" timestamptz NOT NULL DEFAULT now(), title text NOT NULL, color text NOT NULL, reviewed boolean NOT NULL DEFAULT false, mixcloud_key text, mixcloud_url text)`.execute(
				db,
			);
			await db.transaction().execute(up);
			await sql`CREATE TABLE archive_publication_state (id integer PRIMARY KEY)`.execute(
				db,
			);
			await sql`INSERT INTO archive_publication_state VALUES (1)`.execute(db);
			await sql`INSERT INTO tags (title, color, reviewed) VALUES ('İ HOUSE', '#123456', false), ('Reviewed', '#abcdef', true)`.execute(
				db,
			);
			const before = await db
				.selectFrom("tags")
				.selectAll()
				.orderBy("id")
				.execute();
			const settings = await db
				.selectFrom("tag_color_settings")
				.selectAll()
				.execute();
			const preview = await service.prepare("owner", {
				exclude_reviewed: true,
				text_transform: "lowercase",
			});
			const expected = await sql<{
				title: string;
			}>`SELECT lower(title) AS title FROM tags WHERE id = 1`.execute(db);
			expect(preview.tags[0]?.after.title).toBe(expected.rows[0]?.title);
			expect(preview.tags[1]?.after.title).toBe("Reviewed");
			expect(preview.tags[1]?.excluded).toBe(true);
			expect(preview.counts).toEqual({
				total: 2,
				eligible: 1,
				excluded: 1,
				changed: 1,
			});
			expect(
				await db.selectFrom("tags").selectAll().orderBy("id").execute(),
			).toEqual(before);
			expect(
				await db.selectFrom("tag_color_settings").selectAll().execute(),
			).toEqual(settings);
			expect(preview.tags.every((row) => !Object.hasOwn(row, "before"))).toBe(
				true,
			);
			await expect(
				service.apply("other-owner", preview.preview_id),
			).rejects.toThrow("unavailable");
			const applied = await service.apply("owner", preview.preview_id);
			expect(applied.tags).toEqual(preview.tags.map((tag) => tag.after));
			expect(
				await db
					.selectFrom("tags")
					.selectAll()
					.where("id", "=", 2)
					.executeTakeFirst(),
			).toEqual(before[1]);
			await expect(service.apply("owner", preview.preview_id)).rejects.toThrow(
				"unavailable",
			);
			const stale = await service.prepare("owner", {
				exclude_reviewed: false,
				text_transform: "lowercase",
			});
			await db
				.updateTable("tags")
				.set({ title: "Changed" })
				.where("id", "=", 1)
				.execute();
			await expect(service.apply("owner", stale.preview_id)).rejects.toThrow(
				"changed",
			);
			const retry = await service.prepare("owner", {
				exclude_reviewed: false,
				text_transform: "lowercase",
			});
			await sql`CREATE FUNCTION fail_bulk_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END $$`.execute(
				db,
			);
			await sql`CREATE TRIGGER fail_bulk BEFORE UPDATE ON tags FOR EACH ROW EXECUTE FUNCTION fail_bulk_update()`.execute(
				db,
			);
			await expect(service.apply("owner", retry.preview_id)).rejects.toThrow(
				"forced failure",
			);
			expect(
				(
					await db
						.selectFrom("tags")
						.select("title")
						.where("id", "=", 1)
						.executeTakeFirst()
				)?.title,
			).toBe("Changed");
			await sql`DROP TRIGGER fail_bulk ON tags`.execute(db);
			expect((await service.apply("owner", retry.preview_id)).tags).toEqual(
				retry.tags.map((tag) => tag.after),
			);
			const colors = await service.prepare("owner", {
				exclude_reviewed: false,
				text_transform: "none",
				color_rules: {
					hue_ranges: [[0, 0]],
					saturation_min: 100,
					saturation_max: 100,
					lightness_min: 50,
					lightness_max: 50,
					preferred_lightness: 50,
					brightness_min: 100,
					brightness_max: 100,
				},
			});
			const savedColors = await service.apply("owner", colors.preview_id);
			expect(savedColors.tags.every((tag) => tag.color === "#ff0000")).toBe(
				true,
			);
			expect(savedColors.color_settings?.hue_ranges).toEqual([[0, 0]]);
			expect(
				(
					await db
						.selectFrom("tag_color_settings")
						.select("hue_ranges")
						.executeTakeFirst()
				)?.hue_ranges,
			).toEqual([[0, 0]]);
		} finally {
			service.close();
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(db);
			await db.destroy();
		}
	},
);

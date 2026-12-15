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
		} finally {
			service.close();
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(db);
			await db.destroy();
		}
	},
);

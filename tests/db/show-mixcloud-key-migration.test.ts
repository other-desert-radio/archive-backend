import { expect, test } from "bun:test";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import {
	down,
	up,
} from "../../src/db/migrations/0055_add_show_mixcloud_key.js";

const databaseUrl = process.env.SHOW_MIGRATION_TEST_DATABASE_URL;
test.skipIf(!databaseUrl)(
	"derives a required cloudcast key from the Show URL",
	async () => {
		const schema = `show_mixcloud_key_${crypto.randomUUID().replaceAll("-", "")}`;
		const db = new Kysely({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const legacyUrl =
			"http://Mixcloud.com/ODR/ml%C3%B6-first-show?utm_source=legacy";
		const newUrl = "https://www.mixcloud.com/odr/second-show/#player";
		const read = () =>
			sql<{ url: string; mixcloud_key: string }>`SELECT * FROM shows`.execute(
				db,
			);
		try {
			await sql`CREATE SCHEMA ${sql.id(schema)}`.execute(db);
			await sql`CREATE TABLE shows (url text)`.execute(db);
			await sql`INSERT INTO shows (url) VALUES (${legacyUrl}), (NULL)`.execute(
				db,
			);
			await expect(db.transaction().execute(up)).rejects.toThrow(
				/contains null values/,
			);
			await sql`DELETE FROM shows WHERE url IS NULL`.execute(db);
			await db.transaction().execute(up);
			expect((await read()).rows).toEqual([
				{ url: legacyUrl, mixcloud_key: "/ODR/ml%C3%B6-first-show/" },
			]);

			await sql`UPDATE shows SET url = ${newUrl}`.execute(db);
			expect((await read()).rows).toEqual([
				{ url: newUrl, mixcloud_key: "/odr/second-show/" },
			]);
			for (const url of [
				null,
				"https://mixcloud.com/odr/",
				"https://mixcloud.com.example.org/odr/show/",
			]) {
				await expect(
					sql`INSERT INTO shows (url) VALUES (${url})`.execute(db),
				).rejects.toThrow(/not-null constraint/);
			}
			await db.transaction().execute(down);
			expect((await read()).rows).toEqual([{ url: newUrl }]);
		} finally {
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(db);
			await db.destroy();
		}
	},
);

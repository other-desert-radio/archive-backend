import { expect, test } from "bun:test";
import { promises as fs } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { Kysely, PostgresDialect, sql } from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { Pool } from "pg";
import { mixcloudImportRoutes } from "../../src/admin/routes/mixcloud-imports/index.js";
import type { Database } from "../../src/db/types.js";
import { mixcloudReviewSource } from "../../src/utils/index.js";

const databaseUrl = process.env.MIXCLOUD_IMPORT_TEST_DATABASE_URL;
test.skipIf(!databaseUrl)(
	"review applies atomically, rejects keep, and rejects stale source",
	async () => {
		const schema = `review_${crypto.randomUUID().replaceAll("-", "")}`;
		const db = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const app = Fastify();
		try {
			await sql`CREATE SCHEMA ${sql.id(schema)}`.execute(db);
			const result = await new Migrator({
				db,
				migrationTableSchema: schema,
				provider: new FileMigrationProvider({
					fs,
					path,
					migrationFolder: path.resolve(
						import.meta.dir,
						"../../src/db/migrations",
					),
				}),
			}).migrateToLatest();
			if (result.error) throw result.error;
			await db
				.insertInto("djs")
				.values({ title: "Known DJ", bio: "bio" })
				.execute();
			const special = await db
				.insertInto("specials")
				.values({ title: "Special" })
				.returning("id")
				.executeTakeFirstOrThrow();
			const created = await db
				.insertInto("shows")
				.values({
					title: "Manual title",
					description: "<p>Keep description</p>",
					tracklist: JSON.stringify([
						{ artist: "A", song: "B", start_time: 0 },
					]),
					special_id: special.id,
					date: new Date("2026-01-01Z"),
					duration: 60,
					url: "https://example.test/old",
					mixcloud_image_small: "https://example.test/old-small",
					mixcloud_image_large: "https://example.test/old-large",
				})
				.returningAll()
				.executeTakeFirstOrThrow();
			await db
				.insertInto("show_djs")
				.values({ show_id: created.id, dj_id: 1 })
				.execute();
			const tracking = await db
				.insertInto("mixcloud_import")
				.values({
					key: "/changed/",
					show_id: created.id,
					imported_at: new Date("2026-01-02Z"),
					data_changed: true,
					name: "Latest source",
					url: "https://example.test/new",
					duration: 120,
					image_small: "https://example.test/small",
					image_large: "https://example.test/large",
					mixcloud_tags: JSON.stringify([]),
				})
				.returningAll()
				.executeTakeFirstOrThrow();
			await app.register(mixcloudImportRoutes(db));
			const source = mixcloudReviewSource({
				key: tracking.key,
				show_id: created.id,
				name: "Latest source",
				url: "https://example.test/new",
				duration: 120,
				image_small: "https://example.test/small",
				image_large: "https://example.test/large",
				mixcloud_tags: [],
			});
			const show = {
				title: "Reviewed",
				date: "2026-02-01",
				duration: 120,
				url: source.url,
				mixcloud_image_small: source.image_small,
				mixcloud_image_large: source.image_large,
				djs: [1],
				tags: ["Ambient"],
				special_id: special.id,
				description: "Must not overwrite",
			};
			const post = (body: unknown) =>
				app.inject({
					method: "POST",
					url: "/mixcloud-imports/review",
					payload: body,
				});
			const readTracking = () =>
				db
					.selectFrom("mixcloud_import")
					.selectAll()
					.where("id", "=", tracking.id)
					.executeTakeFirstOrThrow();
			const readShow = () =>
				db
					.selectFrom("shows")
					.selectAll()
					.where("id", "=", created.id)
					.executeTakeFirstOrThrow();
			const pending = () =>
				db
					.updateTable("mixcloud_import")
					.set({ data_changed: true })
					.where("id", "=", tracking.id)
					.execute();

			expect(
				(
					await post({
						id: tracking.id,
						source,
						action: "apply",
						show: { ...show, djs: [999] },
					})
				).statusCode,
			).toBe(400);
			expect((await readTracking()).data_changed).toBe(true);
			expect((await readShow()).title).toBe("Manual title");
			const triggerName = sql.id("reject_review_reset");
			await sql`CREATE FUNCTION ${triggerName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.data_changed = false THEN RAISE EXCEPTION 'reset failed'; END IF; RETURN NEW; END; $$`.execute(
				db,
			);
			await sql`CREATE TRIGGER reject_review_reset BEFORE UPDATE ON mixcloud_import FOR EACH ROW EXECUTE FUNCTION ${triggerName}()`.execute(
				db,
			);
			expect(
				(await post({ id: tracking.id, source, action: "apply", show }))
					.statusCode,
			).toBe(500);
			expect((await readShow()).title).toBe("Manual title");
			expect((await db.selectFrom("tags").selectAll().execute()).length).toBe(
				0,
			);
			expect((await readTracking()).data_changed).toBe(true);
			await sql`DROP TRIGGER reject_review_reset ON mixcloud_import`.execute(
				db,
			);

			const applied = await post({
				id: tracking.id,
				source,
				action: "apply",
				show,
			});
			expect(applied.statusCode).toBe(200);
			expect(applied.json().show).toMatchObject({
				id: created.id,
				title: "Reviewed",
				special: { id: special.id },
				djs: [1],
			});
			expect(await readShow()).toMatchObject({
				title: "Reviewed",
				description: created.description,
				tracklist: created.tracklist,
				createdAt: created.createdAt,
				mixcloud_image_large: source.image_large,
			});
			expect(await readTracking()).toMatchObject({
				data_changed: false,
				show_id: created.id,
				imported_at: tracking.imported_at,
			});
			expect(
				(await post({ id: tracking.id, source, action: "apply", show }))
					.statusCode,
			).toBe(409);

			await pending();
			const beforeConflict = await readShow();
			for (const extra of [{}, { show }]) {
				expect(
					(await post({ id: tracking.id, source, action: "keep", ...extra }))
						.statusCode,
				).toBe(400);
				expect(await readShow()).toEqual(beforeConflict);
				expect((await readTracking()).data_changed).toBe(true);
			}

			await db
				.updateTable("mixcloud_import")
				.set({ name: "Refreshed again" })
				.where("id", "=", tracking.id)
				.execute();
			expect(
				(await post({ id: tracking.id, source, action: "apply", show }))
					.statusCode,
			).toBe(409);
			expect((await readTracking()).data_changed).toBe(true);
			expect(await readShow()).toEqual(beforeConflict);
			expect(
				(await post({ id: 999, source, action: "apply", show })).statusCode,
			).toBe(404);

			await db
				.updateTable("mixcloud_import")
				.set({ show_id: null })
				.where("id", "=", tracking.id)
				.execute();
			expect(
				(await post({ id: tracking.id, source, action: "apply", show }))
					.statusCode,
			).toBe(404);
		} finally {
			await app.close();
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(db);
			await db.destroy();
		}
	},
	30000,
);

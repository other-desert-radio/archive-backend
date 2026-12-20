import { expect, mock, test } from "bun:test";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Kysely, PostgresDialect, sql } from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { Pool } from "pg";
import { syncShowTagChange } from "../../src/admin/routes/tags/sync-show-tag-change.js";
import type { Database } from "../../src/db/types.js";
import type {
	MixcloudCloudcastDetails,
	MixcloudEditResult,
} from "../../src/mixcloud/index.js";

const databaseUrl = process.env.MIXCLOUD_IMPORT_TEST_DATABASE_URL;
test.skipIf(!databaseUrl).each(["delete", "rename"] as const)(
	"syncs one Show tag %s without changing archive tags or assignments",
	async (operation) => {
		const schema = `tag_sync_${crypto.randomUUID().replaceAll("-", "")}`;
		const database = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		try {
			await sql`CREATE SCHEMA ${sql.id(schema)}`.execute(database);
			const migration = await new Migrator({
				db: database,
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
			if (migration.error) throw migration.error;
			const { id: showId } = await database
				.insertInto("shows")
				.values({
					title: "Show",
					mixcloud_image_small: "https://images.test/small.jpg",
					mixcloud_image_large: "https://images.test/large.jpg",
					date: new Date("2026-12-16"),
					duration: 60,
					url: "https://mixcloud.com/odr/show/",
				})
				.returning("id")
				.executeTakeFirstOrThrow();
			const { id: tagId } = await database
				.insertInto("tags")
				.values({ title: "House", color: "#ffffff" })
				.returning("id")
				.executeTakeFirstOrThrow();
			await database
				.insertInto("show_tags")
				.values({ show_id: showId, tag_id: tagId })
				.execute();
			const key = "/odr/show/";
			const target = {
				key: "/genres/house/",
				name: "House",
				url: "https://mixcloud.com/genres/house/",
			};
			const other = {
				key: "/genres/jazz/",
				name: "Jazz",
				url: "https://mixcloud.com/genres/jazz/",
			};
			const renamed = {
				key: "/genres/deep-house/",
				name: "Deep House",
				url: "https://mixcloud.com/genres/deep-house/",
			};
			// Rename starts with both names to verify destination deduplication through reconciliation.
			const opening =
				operation === "rename" ? [target, renamed, other] : [target, other];
			const expectedTags = operation === "rename" ? [renamed, other] : [other];
			let remoteTags = opening;
			let accept = true;
			let failure: MixcloudEditResult | undefined;
			let failRead = false;
			let failReadback = false;
			let written = false;
			const getCloudcast = mock(async (): Promise<MixcloudCloudcastDetails> => {
				if (failRead || (written && failReadback))
					throw new Error("provider read failed");
				return {
					key,
					url: "https://mixcloud.com/odr/show/",
					name: "Remote",
					tags: remoteTags,
					created_time: "2026-12-16T00:00:00Z",
					updated_time: "2026-12-16T00:00:00Z",
					play_count: 0,
					pictures: { large: "image", "1024wx1024h": "image" },
					slug: "show",
					audio_length: 60,
				};
			});
			const editCloudcast = mock(async (): Promise<MixcloudEditResult> => {
				written = true;
				if (failure) return failure;
				if (accept) remoteTags = expectedTags;
				return { success: true, key, providerStatus: 200 };
			});
			const warn = mock(() => {});
			const run = (cloudcastKey = key) =>
				syncShowTagChange({
					database,
					logger: { warn },
					client: { getCloudcast, editCloudcast },
					token: "test-token",
					showId,
					cloudcastKey,
					change: {
						operation,
						tag: { title: "House", mixcloud_key: target.key },
						new_title: "Deep House",
					},
				});
			expect(await run()).toEqual({ status: "stale" });
			expect(getCloudcast).not.toHaveBeenCalled();
			const { id: importId } = await database
				.insertInto("mixcloud_import")
				.values({
					key,
					show_id: showId,
					imported_at: new Date(),
					name: "Stored",
					mixcloud_tags: JSON.stringify(opening),
					data_changed: true,
				})
				.returning("id")
				.executeTakeFirstOrThrow();
			const readImport = () =>
				database
					.selectFrom("mixcloud_import")
					.selectAll()
					.where("id", "=", importId)
					.executeTakeFirstOrThrow();
			expect(await run("/odr/changed/")).toEqual({ status: "stale" });
			expect(warn).not.toHaveBeenCalled();
			await database
				.insertInto("mixcloud_import")
				.values({
					key: "/odr/duplicate/",
					show_id: showId,
					imported_at: new Date(),
				})
				.execute();
			expect(await run()).toEqual({ status: "stale" });
			expect(warn).toHaveBeenCalledWith(
				{ showId, cloudcastKey: key, operation },
				expect.stringContaining("ambiguous Mixcloud imports"),
			);
			expect(getCloudcast).not.toHaveBeenCalled();
			await database
				.deleteFrom("mixcloud_import")
				.where("key", "=", "/odr/duplicate/")
				.execute();
			failure = { success: false, reason: "rate_limited", retryAfter: "60" };
			expect(await run()).toEqual({ status: "failed", outcome: failure });
			expect((await readImport()).mixcloud_tags).toEqual(opening);
			failure = undefined;
			accept = false;
			expect(await run()).toEqual({ status: "unconfirmed" });
			expect((await readImport()).mixcloud_tags).toEqual(opening);
			accept = true;
			failRead = true;
			await expect(run()).rejects.toThrow("provider read failed");
			failRead = false;
			written = false;
			failReadback = true;
			await expect(run()).rejects.toThrow("provider read failed");
			expect((await readImport()).mixcloud_tags).toEqual(opening);
			failReadback = false;
			remoteTags = opening;
			expect((await run()).status).toBe("confirmed");
			expect(await readImport()).toMatchObject({
				mixcloud_tags: expectedTags,
				name: "Stored",
				data_changed: true,
			});
			const writes = editCloudcast.mock.calls.length;
			expect((await run()).status).toBe("confirmed");
			expect(editCloudcast.mock.calls.length).toBe(writes);
			if (operation === "rename") {
				// Neither name exists: do not recreate a tag the provider no longer has.
				remoteTags = [other];
				expect(await run()).toMatchObject({
					status: "confirmed",
					skipped: "target_absent",
				});
				expect(editCloudcast.mock.calls.length).toBe(writes);
				remoteTags = expectedTags;
			}
			const newer = [{ ...other, name: "Newer snapshot" }];
			await database
				.updateTable("mixcloud_import")
				.set({ mixcloud_tags: JSON.stringify(newer) })
				.where("id", "=", importId)
				.execute();
			remoteTags = opening;
			expect((await run()).status).toBe("confirmed");
			expect((await readImport()).mixcloud_tags).toEqual(newer);
			await database
				.updateTable("mixcloud_import")
				.set({ mixcloud_tags: JSON.stringify(remoteTags) })
				.where("id", "=", importId)
				.execute();
			await sql`CREATE FUNCTION reject_tag_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'snapshot write failed'; END $$`.execute(
				database,
			);
			await sql`CREATE TRIGGER reject_tag_snapshot BEFORE UPDATE ON mixcloud_import FOR EACH ROW EXECUTE FUNCTION reject_tag_snapshot()`.execute(
				database,
			);
			await expect(run()).rejects.toThrow();
			expect(
				await database
					.selectFrom("show_tags")
					.selectAll()
					.where("tag_id", "=", tagId)
					.execute(),
			).toHaveLength(1);
			expect(
				await database
					.selectFrom("tags")
					.select("title")
					.where("id", "=", tagId)
					.executeTakeFirstOrThrow(),
			).toEqual({ title: "House" });
			expect(
				await database
					.selectFrom("tags")
					.selectAll()
					.where("id", "=", tagId)
					.execute(),
			).toHaveLength(1);
		} finally {
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(
				database,
			);
			await database.destroy();
		}
	},
	30000,
);

import { expect, test } from "bun:test";
import Fastify from "fastify";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import type { MixcloudCloudcast } from "../../src/admin/routes/mixcloud-imports/index.js";
import {
	persistMixcloud,
	persistMixcloudDetails,
	persistMixcloudEntry,
} from "../../src/admin/routes/mixcloud-imports/persist-mixcloud.js";
import { showRoutes } from "../../src/admin/routes/shows/index.js";
import { up as createShows } from "../../src/db/migrations/0002_create_shows_table.js";
import { up as createImports } from "../../src/db/migrations/0018_create_mixcloud_import_table.js";
import { up as addMetadata } from "../../src/db/migrations/0019_add_mixcloud_source_metadata.js";
import { up as addFlag } from "../../src/db/migrations/0021_add_mixcloud_data_changed.js";
import { up as addParserResults } from "../../src/db/migrations/0022_add_mixcloud_parser_results.js";
import { up as addSourceTags } from "../../src/db/migrations/0025_add_mixcloud_source_tags.js";
import { up as dropTagKeys } from "../../src/db/migrations/0026_drop_mixcloud_tag_keys.js";
import { up as addRefreshState } from "../../src/db/migrations/0052_add_mixcloud_refresh_state.js";
import { up as addExclusion } from "../../src/db/migrations/0053_add_mixcloud_import_exclusion.js";
import { up as addDetails } from "../../src/db/migrations/0054_add_mixcloud_import_details.js";
import type { Database } from "../../src/db/types.js";
import { createMixcloudClient } from "../../src/mixcloud/index.js";
import {
	decodeMixcloudEntry,
	MIXCLOUD_PARSER_VERSION,
} from "../../src/utils/index.js";

const databaseUrl = process.env.MIXCLOUD_MIGRATION_TEST_DATABASE_URL;
const entry: MixcloudCloudcast = {
	key: "/odr/source/",
	url: "https://www.mixcloud.com/source/",
	name: "Source show",
	created_time: "2026-09-01T12:00:00Z",
	updated_time: "2026-09-01T12:00:00Z",
	play_count: 0,
	slug: "source",
	audio_length: 3600,
	pictures: {
		large: "https://example.test/small.jpg",
		"1024wx1024h": "https://example.test/large.jpg",
	},
	tags: [
		{ key: "/a/", url: "https://example.test/a", name: "A" },
		{ key: "/b/", url: "https://example.test/b", name: "B" },
	],
};

test.skipIf(!databaseUrl)(
	"single-entry persistence maps fields, detects changes, and preserves imports",
	async () => {
		const schema = `mixcloud_persist_${crypto.randomUUID().replaceAll("-", "")}`;
		const db = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const read = () =>
			db
				.selectFrom("mixcloud_import")
				.selectAll()
				.where("key", "=", entry.key)
				.executeTakeFirstOrThrow();
		const app = Fastify();
		try {
			await sql`CREATE SCHEMA ${sql.id(schema)}`.execute(db);
			await createShows(db);
			await createImports(db);
			await addMetadata(db);
			await db.schema
				.alterTable("mixcloud_import")
				.addColumn("mixcloud_tag_keys", sql`text[]`)
				.execute();
			await addFlag(db);
			await addParserResults(db);
			await addSourceTags(db);
			await dropTagKeys(db);
			await addRefreshState(db);
			await addExclusion(db);
			await addDetails(db);
			await persistMixcloudEntry(db, entry);
			await persistMixcloudEntry(db, { ...entry, key: "/missing-later/" });
			const first = await read();
			await db
				.updateTable("mixcloud_import")
				.set({ excluded_from_import: true })
				.where("key", "=", entry.key)
				.execute();
			await persistMixcloudEntry(db, entry);
			expect((await read()).excluded_from_import).toBe(true);
			await db
				.updateTable("mixcloud_import")
				.set({ excluded_from_import: false })
				.where("key", "=", entry.key)
				.execute();
			expect(first).toMatchObject({
				key: entry.key,
				url: entry.url,
				name: entry.name,
				duration: 3600,
				image_small: "https://example.test/small.jpg",
				image_large: "https://example.test/large.jpg",
				mixcloud_tags: [
					{ key: "/a/", name: "A", url: "https://example.test/a" },
					{ key: "/b/", name: "B", url: "https://example.test/b" },
				],
				show_id: null,
				imported_at: null,
				excluded_from_import: false,
				data_changed: false,
			});
			expect(first.created_time?.toISOString()).toBe(
				"2026-09-01T12:00:00.000Z",
			);
			await persistMixcloudEntry(db, { ...entry, name: "Pending changed" });
			expect((await read()).data_changed).toBe(false);
			for (const pictures of [
				{ ...entry.pictures, large: "pending-small.jpg" },
				{ ...entry.pictures, "1024wx1024h": "pending-large.jpg" },
			]) {
				await persistMixcloudEntry(db, entry);
				await persistMixcloudEntry(db, { ...entry, pictures });
				expect(await read()).toMatchObject({
					image_small: pictures.large,
					image_large: pictures["1024wx1024h"],
					show_id: null,
					imported_at: null,
					excluded_from_import: false,
					data_changed: false,
				});
			}
			await persistMixcloudEntry(db, entry);
			const show = await sql<{
				id: number;
			}>`INSERT INTO shows (title, date, duration) VALUES ('Approved', '2026-09-01', 3600) RETURNING id`.execute(
				db,
			);
			const showId = show.rows[0]?.id;
			if (showId === undefined) throw new Error("Test Show was not created");
			const importedAt = new Date("2026-10-01T12:00:00Z");
			await db
				.updateTable("mixcloud_import")
				.set({
					show_id: showId,
					imported_at: importedAt,
				})
				.where("key", "=", entry.key)
				.execute();
			await persistMixcloudEntry(db, {
				...entry,
				tags: [...entry.tags, ...entry.tags].reverse(),
				play_count: 500,
			});
			expect((await read()).data_changed).toBe(false);
			let readFails = false;
			let readCount = 0;
			const client = createMixcloudClient(
				{
					clientId: "test",
					clientSecret: "test",
					redirectUri: "http://localhost/callback",
					tokenEncryptionKey: Buffer.alloc(32),
				},
				{
					fetcher: async (url) => {
						expect(url.pathname).toBe(entry.key);
						readCount += 1;
						if (readFails) {
							return new Response(null, { status: 404 });
						}
						return Response.json({
							...entry,
							description: "Opening description",
							sections: [
								{ section_type: "chapter", chapter: "Intro", start_time: 0 },
							],
						});
					},
				},
			);
			await app.register(showRoutes(db, { client, store: {} as never }));
			const refresh = (id: number) =>
				app.inject({
					method: "POST",
					url: "/shows/refresh-mixcloud",
					payload: { id },
				});
			expect((await refresh(showId + 1)).json()).toEqual({
				status: "unlinked",
			});
			expect(readCount).toBe(0);
			readFails = true;
			expect((await refresh(showId)).json()).toEqual({ status: "unavailable" });
			expect((await read()).remote_description).toBeNull();
			readFails = false;
			const response = await refresh(showId);
			expect(response.statusCode).toBe(200);
			expect(response.json()).toMatchObject({
				status: "linked",
				dataChanged: false,
				description: "Opening description",
				tracklist: [{ chapter: "Intro", start_time: 0 }],
			});
			expect(readCount).toBe(2);
			await persistMixcloudEntry(db, entry);
			expect(await read()).toMatchObject({
				remote_description: "Opening description",
				remote_tracklist: [{ chapter: "Intro", start_time: 0 }],
			});
			expect(
				await persistMixcloudDetails(db, {
					...entry,
					description: "",
					sections: [],
				}),
			).toMatchObject({ dataChanged: true, description: "", tracklist: [] });
			await persistMixcloudDetails(db, entry);
			expect(await read()).toMatchObject({
				data_changed: true,
				remote_description: "",
				remote_tracklist: [],
			});
			for (const changed of [
				{ ...entry, name: "Changed" },
				{ ...entry, url: "https://example.test/new" },
				{ ...entry, created_time: "2026-09-02T12:00:00Z" },
				{ ...entry, audio_length: 4000 },
				{ ...entry, pictures: { ...entry.pictures, large: "new-small" } },
				{
					...entry,
					pictures: { ...entry.pictures, "1024wx1024h": "new-large" },
				},
				{ ...entry, tags: [] },
				{
					...entry,
					tags: entry.tags.map((tag) => ({
						...tag,
						url: "https://example.test/changed",
					})),
				},
				{
					...entry,
					tags: entry.tags.map((tag) => ({ ...tag, name: "MiXeD Genre" })),
				},
			]) {
				await persistMixcloudEntry(db, entry);
				await db
					.updateTable("mixcloud_import")
					.set({ data_changed: false })
					.where("key", "=", entry.key)
					.execute();
				await persistMixcloudEntry(db, changed);
				expect((await read()).data_changed).toBe(true);
				await persistMixcloudEntry(db, changed);
				expect((await read()).data_changed).toBe(true);
			}
			const saved = await read();
			expect(saved.id).toBe(first.id);
			expect(saved.createdAt).toEqual(first.createdAt);
			expect(saved.show_id).toBe(showId);
			expect(saved.imported_at).toEqual(importedAt);
			expect(
				(await db.selectFrom("shows").select("title").executeTakeFirstOrThrow())
					.title,
			).toBe("Approved");
			expect(
				await db
					.selectFrom("mixcloud_import")
					.select("key")
					.orderBy("id")
					.execute(),
			).toHaveLength(2);
			await expect(
				persistMixcloud(db, {
					data: [
						{ ...entry, name: "Must roll back" },
						{ ...entry, key: "/invalid/", audio_length: 1.5 },
					],
				}),
			).rejects.toThrow();
			expect(await read()).toEqual(saved);
			expect(
				await db.selectFrom("mixcloud_import").select("key").execute(),
			).toHaveLength(2);
			await persistMixcloud(db, { data: [] });
			expect(
				(
					await db
						.selectFrom("mixcloud_refresh_state")
						.selectAll()
						.executeTakeFirstOrThrow()
				).refreshed_at,
			).toBeInstanceOf(Date);
			expect(await read()).toEqual(saved);
			const matchedEntry = { ...entry, name: "Ethan - Side A, April 6, 2020" };
			await persistMixcloud(db, { data: [matchedEntry] });
			expect(await read()).toMatchObject({
				...decodeMixcloudEntry(matchedEntry),
				id: first.id,
				show_id: showId,
				imported_at: importedAt,
			});
			await db
				.updateTable("mixcloud_import")
				.set({ data_changed: false })
				.where("key", "=", entry.key)
				.execute();
			const parsed = decodeMixcloudEntry(matchedEntry);
			if (parsed === undefined)
				throw new Error("Expected the fixture to match");
			const updatedResult = {
				...parsed,
				derived_title: "Updated suggestion",
				parser_version: MIXCLOUD_PARSER_VERSION + 1,
			};
			await persistMixcloud(
				db,
				{ data: [matchedEntry] },
				undefined,
				new Map([[entry.key, updatedResult]]),
			);
			expect(await read()).toMatchObject({
				derived_title: "Updated suggestion",
				parser_version: MIXCLOUD_PARSER_VERSION + 1,
				excluded_from_import: false,
				data_changed: false,
				show_id: showId,
				imported_at: importedAt,
			});
			expect(
				(await db.selectFrom("shows").select("title").executeTakeFirstOrThrow())
					.title,
			).toBe("Approved");
			for (const name of [
				"Unstructured show",
				"K Sera Sarah's Beyond Karaoke Episode 12 - Free Will or Free Won't",
			]) {
				await persistMixcloud(db, { data: [matchedEntry] });
				await persistMixcloud(db, { data: [{ ...matchedEntry, name }] });
				expect(await read()).toMatchObject({
					derived_title: null,
					derived_date: null,
					decoded_djs: null,
					parser_key: null,
					date_source: null,
					parser_version: MIXCLOUD_PARSER_VERSION,
					id: first.id,
					createdAt: first.createdAt,
					show_id: showId,
					imported_at: importedAt,
				});
			}
			await persistMixcloud(db, { data: [matchedEntry] });
			expect(await read()).toMatchObject(
				decodeMixcloudEntry(matchedEntry) ?? {},
			);
		} finally {
			await app.close();
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(db);
			await db.destroy();
		}
	},
);

for (const [name, source, date] of [
	["Ethan - Side A, April 6, 2020", "title", "2020-04-06"],
	["Caroline and Ethan - Show", "created_time", "2026-09-01"],
	["Unstructured show", null, null],
	[
		"K Sera Sarah's Beyond Karaoke Episode 12 - Free Will or Free Won't",
		null,
		null,
	],
] as const) {
	test(`upserts parser suggestions for ${name}`, async () => {
		const queries: { sql: string; parameters: unknown[] }[] = [];
		const db = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: {
					connect: async () => ({
						query: async (sql: string, parameters: unknown[]) => {
							queries.push({ sql, parameters });
							return { rows: [] };
						},
						release: () => {},
					}),
					end: async () => {},
				} as never,
			}),
		});
		try {
			await persistMixcloud(db, { data: [{ ...entry, name }] });
			const insert = queries.find((query) => query.sql.startsWith("insert"));
			expect(insert).toBeDefined();
			for (const field of [
				"derived_title",
				"derived_date",
				"decoded_djs",
				"parser_version",
				"parser_key",
				"date_source",
			]) {
				expect(insert?.sql).toContain(`"${field}"`);
				expect(insert?.sql).toContain(`"${field}" = "excluded"."${field}"`);
			}
			expect(insert?.parameters).toContain(MIXCLOUD_PARSER_VERSION);
			expect(insert?.parameters).toContain(
				JSON.stringify([
					{ key: "/a/", name: "A", url: "https://example.test/a" },
					{ key: "/b/", name: "B", url: "https://example.test/b" },
				]),
			);
			if (source === null) {
				expect(
					insert?.parameters.filter((value) => value === null),
				).toHaveLength(5);
			} else {
				expect(insert?.parameters).toContain(source);
				expect(insert?.parameters).toContainEqual(
					new Date(`${date}T00:00:00Z`),
				);
				expect(insert?.parameters).toContainEqual(
					source === "title"
						? ["Ethan Primason"]
						: ["Caroline", "Ethan Primason"],
				);
			}
			expect(queries.at(-1)?.sql).toBe("commit");
		} finally {
			await db.destroy();
		}
	});
}

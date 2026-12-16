import { expect, test } from "bun:test";
import { promises as fs } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { Kysely, PostgresDialect, sql } from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { Pool } from "pg";
import { showRoutes } from "../../src/admin/routes/shows/index.js";
import type { ArchiveAuth } from "../../src/auth/auth.js";
import type { Database } from "../../src/db/types.js";
import {
	createMixcloudClient,
	createMixcloudStore,
} from "../../src/mixcloud/index.js";

const databaseUrl = process.env.MIXCLOUD_IMPORT_TEST_DATABASE_URL;
test.skipIf(!databaseUrl)(
	"checks remote conflicts before commit and reports provider failures after commit",
	async () => {
		const schema = `confirm_mixcloud_${crypto.randomUUID().replaceAll("-", "")}`;
		const database = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const app = Fastify();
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
			if (migration.error) {
				throw migration.error;
			}
			const { id: specialId } = await database
				.insertInto("specials")
				.values({ title: "Test Special" })
				.returning("id")
				.executeTakeFirstOrThrow();
			const { id } = await database
				.insertInto("shows")
				.values({
					title: "Opening archive title",
					date: new Date("2026-12-16"),
					duration: 60,
					special_id: specialId,
					url: "https://www.mixcloud.com/odr/show/",
					mixcloud_image_small: "https://example.test/small.jpg",
					mixcloud_image_large: "https://example.test/large.jpg",
				})
				.returning("id")
				.executeTakeFirstOrThrow();
			const key = "/odr/show/";
			const { id: importId } = await database
				.insertInto("mixcloud_import")
				.values({ key, show_id: id, imported_at: new Date() })
				.returning("id")
				.executeTakeFirstOrThrow();
			const loadTitle = async () =>
				(
					await database
						.selectFrom("shows")
						.select("title")
						.where("id", "=", id)
						.executeTakeFirstOrThrow()
				).title;
			let remoteTitle = "Changed remotely";
			let providerAccepts = false;
			let connected = true;
			const writes: {
				archiveTitle: string;
				alias: FormDataEntryValue | null;
			}[] = [];
			const encryptionKey = Buffer.alloc(32).toString("base64");
			const client = createMixcloudClient(
				{
					clientId: "test",
					clientSecret: "test",
					redirectUri: "http://localhost/callback",
					tokenEncryptionKey: Buffer.alloc(32),
				},
				{
					fetcher: async (url, options) => {
						if (options.method === "POST") {
							expect(url.pathname).toBe(`/upload${key}edit/`);
							expect(new Headers(options.headers).get("Authorization")).toBe(
								"Bearer editor-token",
							);
							if (!(options.body instanceof FormData)) {
								throw new Error("Expected metadata form");
							}
							writes.push({
								archiveTitle: await loadTitle(),
								alias: options.body.get("name"),
							});
							return providerAccepts
								? Response.json({ result: { success: true, key } })
								: new Response(null, { status: 403 });
						}
						expect(url.pathname).toBe(key);
						return Response.json({
							key,
							url: "https://www.mixcloud.com/odr/show/",
							name: remoteTitle,
							created_time: "2026-12-16T00:00:00Z",
							updated_time: "2026-12-16T00:00:00Z",
							audio_length: 60,
							play_count: 0,
							slug: "show",
							pictures: {
								large: "https://example.test/small.jpg",
								"1024wx1024h": "https://example.test/large.jpg",
							},
							tags: [
								{
									key: "/genres/test/",
									name: "Unrelated remote tag",
									url: "https://www.mixcloud.com/genres/test/",
								},
							],
						});
					},
				},
			);
			await app.register(
				showRoutes(
					database,
					{
						client,
						store: {
							...createMixcloudStore(database, encryptionKey),
							getAccessToken: async (userId) => {
								expect(userId).toBe("editor");
								return connected ? "editor-token" : undefined;
							},
						},
					},
					{
						api: {
							getSession: async () => ({
								user: { id: "editor", role: "editor" },
							}),
						},
					} as unknown as ArchiveAuth,
				),
			);
			const draft = {
				id,
				title: "Saved archive title",
				date: "2026-12-16",
				duration: 60,
				special_id: specialId,
				djs: [],
				url: "https://www.mixcloud.com/odr/show/",
				mixcloud_image_small: "https://example.test/small.jpg",
				mixcloud_image_large: "https://example.test/large.jpg",
			};
			const confirm = (title: string, archiveDraft = draft) =>
				app.inject({
					method: "POST",
					url: "/shows/confirm-mixcloud-edit",
					payload: {
						draft: archiveDraft,
						importId,
						observed: { title, tags: [] },
						changes: { title: "Confirmed alias" },
					},
				});
			const conflict = await confirm("Stale alias");
			expect(conflict.json()).toMatchObject({
				status: "conflict",
				fields: ["title"],
				current: { title: remoteTitle },
			});
			expect(await loadTitle()).toBe("Opening archive title");
			expect(writes).toHaveLength(0);

			const invalid = await confirm(remoteTitle, {
				...draft,
				special_id: specialId + 100,
			});
			expect(invalid.statusCode).toBe(400);
			expect(await loadTitle()).toBe("Opening archive title");
			expect(writes).toHaveLength(0);

			const failed = await confirm(remoteTitle);
			expect(failed.json()).toEqual({
				status: "saved",
				mixcloud: {
					status: "failed",
					url: "https://www.mixcloud.com/odr/show/",
				},
			});
			expect(writes).toEqual([
				{ archiveTitle: "Saved archive title", alias: "Confirmed alias" },
			]);

			providerAccepts = true;
			remoteTitle = "New opening alias";
			const accepted = await confirm(remoteTitle, {
				...draft,
				title: "Another archive title",
			});
			expect(accepted.json()).toEqual({
				status: "saved",
				mixcloud: { status: "accepted" },
			});
			expect(writes[1]).toEqual({
				archiveTitle: "Another archive title",
				alias: "Confirmed alias",
			});

			connected = false;
			const disconnected = await confirm(remoteTitle, {
				...draft,
				title: "Saved while disconnected",
			});
			expect(disconnected.json()).toMatchObject({
				status: "saved",
				mixcloud: { status: "failed" },
			});
			expect(await loadTitle()).toBe("Saved while disconnected");
			expect(writes).toHaveLength(2);
		} finally {
			await app.close();
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(
				database,
			);
			await database.destroy();
		}
	},
);

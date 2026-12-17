import { expect, mock, spyOn, test } from "bun:test";
import { promises as fs } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import {
	Kysely,
	type KyselyPlugin,
	PostgresDialect,
	type QueryId,
	sql,
} from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { Pool } from "pg";
import { isMatching } from "ts-pattern";
import { adminRoutes } from "../../src/admin/admin.js";
import {
	type CoordinateTagDeletionParams,
	coordinateTagDeletion,
} from "../../src/admin/routes/tags/coordinate-tag-deletion.js";
import { tagRoutes } from "../../src/admin/routes/tags/index.js";
import { readTagDeletionRetry } from "../../src/admin/routes/tags/tag-deletion-retry-token.js";
import type { Database } from "../../src/db/types.js";
import {
	createMixcloudClient,
	createMixcloudStore,
	MixcloudClientError,
	type MixcloudCloudcastDetails,
	type MixcloudEditResult,
} from "../../src/mixcloud/index.js";

const databaseUrl = process.env.MIXCLOUD_IMPORT_TEST_DATABASE_URL;
test.skipIf(!databaseUrl)(
	"coordinates best-effort deletion, retries and assignment rechecks",
	async () => {
		const schema = `tag_bulk_${crypto.randomUUID().replaceAll("-", "")}`;
		const database = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const logger = Fastify().log;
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
			const fixture = async () => {
				const tagKey = `/genres/house-${crypto.randomUUID()}/`;
				const { id: tagId } = await database
					.insertInto("tags")
					.values({
						title: `House ${crypto.randomUUID()}`,
						color: "#ffffff",
						mixcloud_key: tagKey,
					})
					.returning("id")
					.executeTakeFirstOrThrow();
				const target = {
					key: tagKey,
					name: "House",
					url: "https://www.mixcloud.com/genres/house/",
				};
				const other = {
					key: "/genres/jazz/",
					name: "Jazz",
					url: "https://www.mixcloud.com/genres/jazz/",
				};
				const remote = new Map<string, MixcloudCloudcastDetails>();
				const failures = new Map<string, MixcloudEditResult>();
				const readErrors = new Map<string, Error>();
				const keepTags = new Set<string>();
				let onEdit: (() => Promise<void>) | undefined;
				const addShow = async (title: string, linked = true) => {
					const { id } = await database
						.insertInto("shows")
						.values({
							title,
							date: new Date("2026-12-16"),
							duration: 60,
							url: "https://www.mixcloud.com/odr/url-only/",
							mixcloud_image_small: "https://images.test/small.jpg",
							mixcloud_image_large: "https://images.test/large.jpg",
						})
						.returning("id")
						.executeTakeFirstOrThrow();
					await database
						.insertInto("show_tags")
						.values({ show_id: id, tag_id: tagId })
						.execute();
					const key = `/odr/show-${id}/`;
					const cloudcast: MixcloudCloudcastDetails = {
						key,
						name: title,
						url: `https://www.mixcloud.com${key}`,
						tags: [target, other],
						created_time: "2026-12-16T00:00:00Z",
						updated_time: "2026-12-16T00:00:00Z",
						play_count: 0,
						pictures: { large: "image", "1024wx1024h": "image" },
						slug: `show-${id}`,
						audio_length: 60,
					};
					remote.set(key, cloudcast);
					if (linked)
						await database
							.insertInto("mixcloud_import")
							.values({
								key,
								show_id: id,
								imported_at: new Date(),
								mixcloud_tags: JSON.stringify(cloudcast.tags),
							})
							.execute();
					return { id, key };
				};
				const getCloudcast = mock(async (key: string) => {
					const error = readErrors.get(key);
					if (error) throw error;
					const value = remote.get(key);
					if (!value) throw new Error("missing test cloudcast");
					return value;
				});
				const editCloudcast = mock(
					async (_token: string, key: string): Promise<MixcloudEditResult> => {
						await onEdit?.();
						const failure = failures.get(key);
						if (failure) return failure;
						const value = remote.get(key);
						if (!value) throw new Error("missing test cloudcast");
						if (!keepTags.has(key))
							remote.set(key, { ...value, tags: [other] });
						return { success: true, key, providerStatus: 200 };
					},
				);
				const run = (overrides: Partial<CoordinateTagDeletionParams> = {}) =>
					coordinateTagDeletion({
						database,
						logger,
						tagId,
						client: { getCloudcast, editCloudcast },
						token: "test-token",
						action: "sync",
						...overrides,
					});
				const exists = async () =>
					(await database
						.selectFrom("tags")
						.select("id")
						.where("id", "=", tagId)
						.executeTakeFirst()) !== undefined;
				return {
					tagId,
					addShow,
					getCloudcast,
					editCloudcast,
					failures,
					readErrors,
					keepTags,
					remote,
					run,
					exists,
					setOnEdit: (callback: () => Promise<void>) => {
						onEdit = callback;
					},
				};
			};

			// Exercise the existing authenticated endpoint with real assignments and signed retries.
			{
				const f = await fixture();
				const a = await f.addShow("A endpoint success");
				const b = await f.addShow("B endpoint failure");
				f.failures.set(b.key, {
					success: false,
					reason: "authorization_denied",
				});
				const secret = "tag-route-test-signing-secret";
				const client = {
					...createMixcloudClient({
						clientId: "test",
						clientSecret: "test",
						redirectUri: "https://example.test/callback",
						tokenEncryptionKey: Buffer.alloc(32),
					}),
					getCloudcast: f.getCloudcast,
					editCloudcast: f.editCloudcast,
				};
				const store = createMixcloudStore(
					database,
					Buffer.alloc(32).toString("base64"),
				);
				const credentials = spyOn(store, "getAccessToken").mockResolvedValue(
					"test-token",
				);
				const app = Fastify();
				try {
					await app.register(
						adminRoutes(
							{
								options: { secret },
								api: {
									getSession: async () => ({
										user: { id: "editor", role: "editor" },
									}),
								},
							} as never,
							database,
							undefined,
							{ client, store },
						),
					);
					const remove = (payload: object) =>
						app.inject({
							method: "POST",
							url: "/api/admin/remove-tag",
							payload,
						});
					const partial = await remove({ id: f.tagId });
					expect(partial.statusCode).toBe(409);
					expect(partial.headers["cache-control"]).toBe("no-store");
					const body = partial.json();
					expect(
						readTagDeletionRetry({ token: body.retryToken, secret })?.confirmed,
					).toEqual([{ showId: a.id, cloudcastKey: a.key }]);
					expect(credentials).toHaveBeenCalledWith("editor");
					f.getCloudcast.mockClear();
					f.editCloudcast.mockClear();
					f.failures.clear();
					const retried = await remove({
						id: f.tagId,
						retryToken: body.retryToken,
					});
					expect(retried.statusCode).toBe(200);
					expect(retried.json()).toEqual({ id: f.tagId });
					expect(
						f.getCloudcast.mock.calls.some((call) => call[0] === a.key),
					).toBe(false);
					expect(f.editCloudcast.mock.calls.map((call) => call[1])).toEqual([
						b.key,
					]);
					expect(await f.exists()).toBe(false);
				} finally {
					credentials.mockRestore();
					await app.close();
				}
			}

			// Linked targets sync; URL-only Shows and DJ assignments are removed locally.
			{
				const f = await fixture();
				const linked = await f.addShow("A linked");
				await f.addShow("B URL only", false);
				const { id: djId } = await database
					.insertInto("djs")
					.values({ title: "DJ", bio: "" })
					.returning("id")
					.executeTakeFirstOrThrow();
				await database
					.insertInto("dj_tags")
					.values({ dj_id: djId, tag_id: f.tagId })
					.execute();
				expect(await f.run()).toEqual({ status: "deleted", id: f.tagId });
				expect(f.editCloudcast).toHaveBeenCalledTimes(1);
				expect(f.editCloudcast.mock.calls[0]?.[1]).toBe(linked.key);
				expect(
					await database
						.selectFrom("show_tags")
						.selectAll()
						.where("tag_id", "=", f.tagId)
						.execute(),
				).toHaveLength(0);
				expect(
					await database
						.selectFrom("dj_tags")
						.selectAll()
						.where("tag_id", "=", f.tagId)
						.execute(),
				).toHaveLength(0);
				expect(
					await database
						.selectFrom("djs")
						.select("id")
						.where("id", "=", djId)
						.execute(),
				).toHaveLength(1);
				expect(
					await database
						.selectFrom("shows")
						.select("id")
						.where("id", "=", linked.id)
						.execute(),
				).toHaveLength(1);
			}
			// Partial success is carried into retry; new targets are still resolved server-side.
			{
				const f = await fixture();
				const a = await f.addShow("A success");
				const b = await f.addShow("B failed");
				f.failures.set(b.key, {
					success: false,
					reason: "authorization_denied",
				});
				const result = await f.run();
				expect(result.status).toBe("needs_attention");
				if (!isMatching({ status: "needs_attention" }, result))
					throw new Error("expected partial failure");
				expect(result.confirmed).toEqual([
					{ showId: a.id, cloudcastKey: a.key },
				]);
				expect(result.failures).toEqual([
					{
						showId: b.id,
						title: "B failed",
						url: `https://www.mixcloud.com${b.key}`,
						reason: "failed",
					},
				]);
				expect(await f.exists()).toBe(true);
				const c = await f.addShow("C new");
				f.failures.clear();
				f.getCloudcast.mockClear();
				f.editCloudcast.mockClear();
				expect(await f.run({ confirmed: result.confirmed })).toEqual({
					status: "deleted",
					id: f.tagId,
				});
				expect(f.editCloudcast.mock.calls.map((call) => call[1])).toEqual([
					b.key,
					c.key,
				]);
				expect(
					f.getCloudcast.mock.calls.some((call) => call[0] === a.key),
				).toBe(false);
			}
			// A changed cloudcast key invalidates a previous success.
			{
				const f = await fixture();
				const show = await f.addShow("Changed");
				expect(
					await f.run({
						confirmed: [{ showId: show.id, cloudcastKey: "/odr/old/" }],
					}),
				).toEqual({ status: "deleted", id: f.tagId });
				expect(f.editCloudcast).toHaveBeenCalledTimes(1);
			}
			// Rate limiting stops requests for later targets.
			{
				const f = await fixture();
				const a = await f.addShow("A limited");
				await f.addShow("B pending");
				f.failures.set(a.key, {
					success: false,
					reason: "rate_limited",
					retryAfter: "60",
				});
				const result = await f.run();
				if (!isMatching({ status: "needs_attention" }, result))
					throw new Error("expected rate limit");
				expect(result.failures.map((failure) => failure.reason)).toEqual([
					"rate_limited",
					"pending",
				]);
				expect(result.failures[0]?.retryAfter).toBe("60");
				expect(f.getCloudcast).toHaveBeenCalledTimes(1);
				expect(f.editCloudcast).toHaveBeenCalledTimes(1);
			}
			// A rate limit on the initial read also stops subsequent provider requests.
			{
				const f = await fixture();
				const a = await f.addShow("A limited read");
				await f.addShow("B pending read");
				f.readErrors.set(
					a.key,
					new MixcloudClientError("cloudcast_failed", 429, "http_error"),
				);
				const result = await f.run();
				if (!isMatching({ status: "needs_attention" }, result)) {
					throw new Error("expected read rate limit");
				}
				expect(result.failures.map(({ reason }) => reason)).toEqual([
					"rate_limited",
					"pending",
				]);
				expect(f.getCloudcast).toHaveBeenCalledTimes(1);
				expect(f.editCloudcast).not.toHaveBeenCalled();
			}
			// Assignments created while syncing prevent premature deletion.
			{
				const f = await fixture();
				await f.addShow("A first");
				f.setOnEdit(async () => {
					await f.addShow("B added during edit");
				});
				const result = await f.run();
				if (!isMatching({ status: "needs_attention" }, result))
					throw new Error("expected pending target");
				expect(result.failures).toMatchObject([
					{ title: "B added during edit", reason: "pending" },
				]);
				expect(await f.exists()).toBe(true);
			}
			// Delete anyway never reads or writes Mixcloud, even with linked targets.
			{
				const f = await fixture();
				await f.addShow("Linked");
				expect(await f.run({ action: "delete_anyway" })).toEqual({
					status: "deleted",
					id: f.tagId,
				});
				expect(f.getCloudcast).not.toHaveBeenCalled();
				expect(f.editCloudcast).not.toHaveBeenCalled();
			}
			{
				const f = await fixture();
				await f.addShow("URL only", false);
				expect(await f.run({ client: undefined, token: undefined })).toEqual({
					status: "deleted",
					id: f.tagId,
				});
			}
			{
				const f = await fixture();
				await f.addShow("Linked");
				const result = await f.run({ token: undefined });
				expect(result).toMatchObject({
					status: "needs_attention",
					failures: [{ reason: "unavailable" }],
				});
				expect(f.getCloudcast).not.toHaveBeenCalled();
			}
			// Read failures stay per Show; private messages never enter response bodies.
			{
				const f = await fixture();
				const show = await f.addShow("Read failure");
				f.readErrors.set(
					show.key,
					new Error("private-token-and-provider-body"),
				);
				const result = await f.run();
				expect(result).toMatchObject({
					status: "needs_attention",
					failures: [{ reason: "failed" }],
				});
				expect(JSON.stringify(result)).not.toContain("private-token");
				expect(await f.exists()).toBe(true);
			}
			{
				const f = await fixture();
				const show = await f.addShow("Unconfirmed");
				f.keepTags.add(show.key);
				expect(await f.run()).toMatchObject({
					status: "needs_attention",
					failures: [{ reason: "unconfirmed" }],
				});
			}

			// A concurrent modify-tag must wait before taking the tag row, not deadlock on DELETE.
			{
				const f = await fixture();
				await f.addShow("Concurrent update");
				const marker = `tag_update_${crypto.randomUUID()}`;
				const writer = new Kysely<Database>({
					dialect: new PostgresDialect({
						pool: new Pool({
							connectionString: databaseUrl,
							options: `-c search_path=${schema}`,
							application_name: marker,
							max: 1,
						}),
					}),
				});
				const app = Fastify();
				const lockedQueries = new Set<QueryId>();
				let update: ReturnType<typeof app.inject> | undefined;
				let updateBlocked = false;
				const plugin: KyselyPlugin = {
					transformQuery: ({ node, queryId }) => {
						if (
							node.kind === "SelectQueryNode" &&
							node.endModifiers?.some(
								(modifier) => modifier.modifier === "ForUpdate",
							) &&
							node.from?.froms.some((table) =>
								isMatching(
									{
										kind: "TableNode",
										table: { identifier: { name: "tags" } },
									},
									table,
								),
							)
						) {
							lockedQueries.add(queryId);
						}
						return node;
					},
					transformResult: async ({ result, queryId }) => {
						if (lockedQueries.delete(queryId)) {
							update = app.inject({
								method: "POST",
								url: "/modify-tag",
								payload: {
									id: f.tagId,
									edit_type: "partial_edit",
									color: "#000000",
								},
							});
							// Start the HTTP request before polling for the real PostgreSQL lock wait.
							void update.then(() => {});
							const deadline = Date.now() + 2000;
							while (Date.now() < deadline) {
								const waiting = await sql<{
									waiting: boolean;
								}>`SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = ${marker} AND wait_event_type = 'Lock') AS waiting`.execute(
									database,
								);
								if (waiting.rows[0]?.waiting) {
									updateBlocked = true;
									break;
								}
								await new Promise((resolve) => setTimeout(resolve, 10));
							}
						}
						return result;
					},
				};
				try {
					await app.register(tagRoutes(writer));
					const deletion = await f.run({
						database: database.withPlugin(plugin),
					});
					expect(deletion).toEqual({ status: "deleted", id: f.tagId });
					expect(updateBlocked).toBe(true);
					expect(update).toBeDefined();
					const response = await update;
					expect(response?.statusCode).toBe(404);
					expect(await f.exists()).toBe(false);
				} finally {
					await update;
					await app.close();
					await writer.destroy();
				}
			}

			// Local database failures surface and preserve the tag.
			{
				const f = await fixture();
				await sql`CREATE FUNCTION reject_tag_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'local delete failed'; END $$`.execute(
					database,
				);
				await sql`CREATE TRIGGER reject_tag_delete BEFORE DELETE ON tags FOR EACH ROW EXECUTE FUNCTION reject_tag_delete()`.execute(
					database,
				);
				await expect(f.run()).rejects.toThrow("local delete failed");
				expect(await f.exists()).toBe(true);
				await sql`DROP TRIGGER reject_tag_delete ON tags`.execute(database);
				expect(await f.run({ tagId: 2147483647 })).toEqual({
					status: "not_found",
				});
				expect(await f.run({ tagId: Number.MAX_SAFE_INTEGER })).toEqual({
					status: "not_found",
				});
			}
		} finally {
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(
				database,
			);
			await database.destroy();
		}
	},
	30000,
);

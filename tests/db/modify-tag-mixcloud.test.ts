import { expect, mock, spyOn, test } from "bun:test";
import { promises as fs } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { Kysely, PostgresDialect, sql } from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { Pool } from "pg";
import { adminRoutes } from "../../src/admin/admin.js";
import {
	readTagRenameRetry,
	signTagRenameRetry,
} from "../../src/admin/routes/tags/tag-rename-retry-token.js";
import type { Database } from "../../src/db/types.js";
import {
	createMixcloudClient,
	createMixcloudStore,
	type MixcloudCloudcastDetails,
	type MixcloudEditResult,
	type ModifyCloudcastTagParams,
} from "../../src/mixcloud/index.js";

const databaseUrl = process.env.MIXCLOUD_IMPORT_TEST_DATABASE_URL;
test.skipIf(!databaseUrl)(
	"modify-tag syncs renames and verifies retry state through the authenticated API",
	async () => {
		const schema = `tag_api_${crypto.randomUUID().replaceAll("-", "")}`;
		const database = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const app = Fastify();
		app.addHook("onError", async (request, _reply, error) => {
			console.error("TAG_API_DEBUG", request.id, error);
		});
		const secret = "tag-rename-endpoint-test-secret";
		let userId = "editor";
		let role: string | null = "editor";
		const remote = new Map<string, MixcloudCloudcastDetails>();
		const failures = new Map<string, MixcloudEditResult>();
		const getCloudcast = mock(async (key: string) => {
			const cloudcast = remote.get(key);
			if (!cloudcast) throw new Error("Missing test cloudcast");
			return cloudcast;
		});
		const editCloudcast = mock(
			async (
				_token: string,
				key: string,
				edit: Parameters<
					ModifyCloudcastTagParams["client"]["editCloudcast"]
				>[2],
			): Promise<MixcloudEditResult> => {
				const failure = failures.get(key);
				if (failure) return failure;
				const cloudcast = remote.get(key);
				if (!cloudcast) throw new Error("Missing test cloudcast");
				remote.set(key, {
					...cloudcast,
					tags: (edit.tags ?? []).map((name) => ({
						name,
						key: `/genres/${encodeURIComponent(name)}/`,
						url: `https://www.mixcloud.com/genres/${encodeURIComponent(name)}/`,
					})),
				});
				return { success: true, key, providerStatus: 200 };
			},
		);
		const store = createMixcloudStore(
			database,
			Buffer.alloc(32).toString("base64"),
		);
		const credentials = spyOn(store, "getAccessToken").mockResolvedValue(
			"test-token",
		);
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
			const client = {
				...createMixcloudClient({
					clientId: "test",
					clientSecret: "test",
					redirectUri: "https://example.test/callback",
					tokenEncryptionKey: Buffer.alloc(32),
				}),
				getCloudcast,
				editCloudcast,
			};
			await app.register(
				adminRoutes(
					{
						options: { secret },
						api: {
							getSession: async () =>
								role === null ? null : { user: { id: userId, role } },
						},
					} as never,
					database,
					undefined,
					{ client, store },
				),
			);
			const edit = (payload: object, headers: Record<string, string> = {}) =>
				app.inject({
					method: "POST",
					url: "/api/admin/modify-tag",
					payload,
					headers,
				});
			const fixture = async () => {
				credentials.mockClear();
				getCloudcast.mockClear();
				editCloudcast.mockClear();
				failures.clear();
				const tag = await database
					.insertInto("tags")
					.values({
						title: `Dub ${crypto.randomUUID()}`,
						color: "#ffffff",
						mixcloud_key: `/genres/${crypto.randomUUID()}/`,
					})
					.returningAll()
					.executeTakeFirstOrThrow();
				const target = {
					name: "Dub",
					key: tag.mixcloud_key ?? "",
					url: "https://www.mixcloud.com/genres/dub/",
				};
				const other = {
					name: "Ambient",
					key: "/genres/ambient/",
					url: "https://www.mixcloud.com/genres/ambient/",
				};
				const addShow = async (title: string, linked = true) => {
					const { id } = await database
						.insertInto("shows")
						.values({
							title,
							date: new Date("2026-12-16"),
							duration: 60,
							url: "https://www.mixcloud.com/odr/url-only/",
							mixcloud_image_small: "small",
							mixcloud_image_large: "large",
						})
						.returning("id")
						.executeTakeFirstOrThrow();
					await database
						.insertInto("show_tags")
						.values({ show_id: id, tag_id: tag.id })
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
						pictures: { large: "small", "1024wx1024h": "large" },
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
				const readTag = () =>
					database
						.selectFrom("tags")
						.selectAll()
						.where("id", "=", tag.id)
						.executeTakeFirstOrThrow();
				const payload = {
					id: tag.id,
					edit_type: "partial_edit",
					title: `${tag.title}wise`,
					color: "#123456",
				};
				return { tag, payload, addShow, readTag };
			};

			// Partial remote success retains all local metadata and signs the exact edit and confirmed links.
			{
				const f = await fixture();
				const a = await f.addShow("A success");
				const b = await f.addShow("B failure");
				await f.addShow("C URL only", false);
				failures.set(b.key, { success: false, reason: "authorization_denied" });
				const partial = await edit(f.payload);
				expect(partial.statusCode).toBe(409);
				expect(partial.headers["cache-control"]).toBe("no-store");
				const body = partial.json();
				expect(body.failures).toMatchObject([
					{
						showId: b.id,
						reason: "failed",
						url: `https://www.mixcloud.com${b.key}`,
					},
				]);
				const saved = readTagRenameRetry({ token: body.retryToken, secret });
				expect(saved).toMatchObject({
					userId,
					tag: {
						id: f.tag.id,
						title: f.tag.title,
						mixcloud_key: f.tag.mixcloud_key,
					},
					edit: f.payload,
					confirmed: [{ showId: a.id, cloudcastKey: a.key }],
				});
				expect(await f.readTag()).toEqual(f.tag);
				expect(credentials).toHaveBeenCalledWith("editor");
				credentials.mockClear();
				getCloudcast.mockClear();
				editCloudcast.mockClear();

				// Invalid retries must fail before credentials, provider requests, or local writes.
				for (const changes of [
					{ title: "Different" },
					{ color: "#abcdef" },
					{ mixcloud_key: "/genres/new/" },
					{ mixcloud_url: "https://example.test/new" },
					{ edit_type: "full_edit" },
				]) {
					expect(
						(
							await edit({
								...f.payload,
								...changes,
								retryToken: body.retryToken,
							})
						).statusCode,
					).toBe(400);
				}
				expect(
					(await edit({ ...f.payload, retryToken: `${body.retryToken}x` }))
						.statusCode,
				).toBe(400);
				userId = "another-editor";
				expect(
					(await edit({ ...f.payload, retryToken: body.retryToken }))
						.statusCode,
				).toBe(400);
				userId = "editor";
				if (!saved) throw new Error("Missing retry state");
				const clock = spyOn(Date, "now").mockReturnValue(
					Date.now() - 16 * 60_000,
				);
				let expired: string;
				try {
					expired = signTagRenameRetry({ state: saved, secret });
				} finally {
					clock.mockRestore();
				}
				expect(
					(await edit({ ...f.payload, retryToken: expired })).statusCode,
				).toBe(400);
				await database
					.updateTable("tags")
					.set({ mixcloud_key: "/genres/changed/" })
					.where("id", "=", f.tag.id)
					.execute();
				expect(
					(await edit({ ...f.payload, retryToken: body.retryToken }))
						.statusCode,
				).toBe(400);
				await database
					.updateTable("tags")
					.set({ mixcloud_key: f.tag.mixcloud_key })
					.where("id", "=", f.tag.id)
					.execute();
				expect(credentials).not.toHaveBeenCalled();
				expect(getCloudcast).not.toHaveBeenCalled();

				// Whitespace normalization is allowed; unchanged successful links must not be requested again.
				failures.clear();
				const success = await edit({
					...f.payload,
					title: ` ${f.payload.title} `,
					color: ` ${f.payload.color} `,
					retryToken: body.retryToken,
				});
				expect(success.statusCode).toBe(200);
				expect(success.json()).toMatchObject({
					id: f.tag.id,
					title: f.payload.title,
					color: f.payload.color,
					reviewed: true,
				});
				expect(editCloudcast.mock.calls.map(([, key]) => key)).toEqual([b.key]);
				expect(getCloudcast.mock.calls.every(([key]) => key === b.key)).toBe(
					true,
				);
				expect(
					(await edit({ ...f.payload, retryToken: body.retryToken }))
						.statusCode,
				).toBe(400);
				expect(
					await database
						.selectFrom("show_tags")
						.select("show_id")
						.where("tag_id", "=", f.tag.id)
						.execute(),
				).toHaveLength(3);
			}

			// Rename anyway skips even broken credential storage and saves the submitted metadata locally.
			{
				const f = await fixture();
				await f.addShow("Unavailable credentials");
				credentials.mockRejectedValue(new Error("private-token"));
				const partial = await edit(f.payload);
				expect(partial.statusCode).toBe(409);
				expect(partial.json().failures).toMatchObject([
					{ reason: "unavailable" },
				]);
				expect(partial.body).not.toContain("private-token");
				credentials.mockClear();
				const success = await edit({ ...f.payload, action: "rename_anyway" });
				expect(success.statusCode).toBe(200);
				expect((await f.readTag()).title).toBe(f.payload.title);
				expect(credentials).not.toHaveBeenCalled();
				expect(getCloudcast).not.toHaveBeenCalled();
				expect(editCloudcast).not.toHaveBeenCalled();
				credentials.mockResolvedValue("test-token");
			}

			// Review, color edits and normalized no-ops stay local even when linked Shows exist.
			{
				const f = await fixture();
				await f.addShow("Local edits");
				for (const payload of [
					{ id: f.tag.id, edit_type: "review", reviewed: false },
					{ id: f.tag.id, edit_type: "partial_edit", color: "#abcdef" },
					{
						id: f.tag.id,
						edit_type: "partial_edit",
						title: ` ${f.tag.title} `,
					},
					{
						id: f.tag.id,
						edit_type: "full_edit",
						title: f.tag.title,
						color: "#abcdef",
					},
				])
					expect((await edit(payload)).statusCode).toBe(200);
				expect((await f.readTag()).mixcloud_key).toBeNull();
				expect(credentials).not.toHaveBeenCalled();
				expect(getCloudcast).not.toHaveBeenCalled();
			}

			// Validation and duplicates are checked before credential access, including local-only overrides.
			{
				const f = await fixture();
				await f.addShow("Validation");
				await database
					.insertInto("tags")
					.values({ title: f.payload.title, color: "#ffffff" })
					.execute();
				for (const payload of [
					f.payload,
					{ ...f.payload, action: "rename_anyway" },
					{ ...f.payload, title: " " },
					{ ...f.payload, color: "bad" },
					{ ...f.payload, mixcloud_url: "bad" },
					{ ...f.payload, retryToken: "" },
					{ ...f.payload, action: "rename_anyway", retryToken: "token" },
					{
						id: f.tag.id,
						edit_type: "review",
						reviewed: true,
						retryToken: "token",
					},
					{ ...f.payload, action: "unknown" },
				])
					expect((await edit(payload)).statusCode).toBe(400);
				expect(await f.readTag()).toEqual(f.tag);
				expect(credentials).not.toHaveBeenCalled();
				expect(getCloudcast).not.toHaveBeenCalled();
				expect((await edit({ ...f.payload, id: 2147483647 })).statusCode).toBe(
					404,
				);
				expect(
					(await edit({ ...f.payload, id: Number.MAX_SAFE_INTEGER }))
						.statusCode,
				).toBe(404);
			}

			// A full edit syncs using the saved remote identity, then commits replacement metadata.
			{
				const f = await fixture();
				const show = await f.addShow("Full edit");
				const success = await edit({
					...f.payload,
					edit_type: "full_edit",
					mixcloud_key: "/genres/replacement/",
					mixcloud_url: "https://example.test/replacement",
				});
				expect(success.statusCode).toBe(200);
				expect(success.json()).toMatchObject({
					mixcloud_key: "/genres/replacement/",
					mixcloud_url: "https://example.test/replacement",
				});
				expect(remote.get(show.key)?.tags.map(({ name }) => name)).toEqual([
					f.payload.title,
					"Ambient",
				]);
			}

			// The shared editor/session/origin guards still apply before any rename work.
			{
				const f = await fixture();
				for (const [nextRole, status] of [
					[null, 401],
					["user", 403],
				] as const) {
					role = nextRole;
					expect((await edit(f.payload)).statusCode).toBe(status);
				}
				role = "editor";
				expect(
					(await edit(f.payload, { origin: "https://untrusted.test" }))
						.statusCode,
				).toBe(403);
				expect(credentials).not.toHaveBeenCalled();
				expect(getCloudcast).not.toHaveBeenCalled();
			}

			// Unexpected local save failures retain local metadata and return a generic 500 response.
			{
				const f = await fixture();
				await f.addShow("Local failure");
				await sql`CREATE FUNCTION reject_tag_api_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private database detail'; END $$`.execute(
					database,
				);
				await sql`CREATE TRIGGER reject_tag_api_update BEFORE UPDATE ON tags FOR EACH ROW EXECUTE FUNCTION reject_tag_api_update()`.execute(
					database,
				);
				const failure = await edit(f.payload);
				expect(failure.statusCode).toBe(500);
				expect(failure.json()).toEqual({ error: "Internal Server Error" });
				expect(await f.readTag()).toEqual(f.tag);
				await sql`DROP TRIGGER reject_tag_api_update ON tags`.execute(database);
			}
		} finally {
			credentials.mockRestore();
			await app.close();
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(
				database,
			);
			await database.destroy();
		}
	},
	30000,
);

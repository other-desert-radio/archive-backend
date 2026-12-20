import { expect, mock, spyOn, test } from "bun:test";
import { promises as fs } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { Kysely, PostgresDialect, sql } from "kysely";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { Pool } from "pg";
import {
	type CoordinateTagRenameParams,
	coordinateTagRename,
} from "../../src/admin/routes/tags/coordinate-tag-rename.js";
import type { Database } from "../../src/db/types.js";
import {
	MixcloudClientError,
	type MixcloudCloudcastDetails,
	type MixcloudEditResult,
	type ModifyCloudcastTagParams,
	modifyCloudcastTag,
} from "../../src/mixcloud/index.js";

const databaseUrl = process.env.MIXCLOUD_IMPORT_TEST_DATABASE_URL;
test.skipIf(!databaseUrl)(
	"coordinates tag renames, retries, local saves and assignment rechecks",
	async () => {
		const schema = `tag_rename_${crypto.randomUUID().replaceAll("-", "")}`;
		const database = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: new Pool({
					connectionString: databaseUrl,
					options: `-c search_path=${schema}`,
				}),
			}),
		});
		const app = Fastify();
		const logger = app.log;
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
				const title = `Dub ${crypto.randomUUID()}`;
				const newTitle = `${title}wise`;
				const tag = await database
					.insertInto("tags")
					.values({
						title,
						color: "#ffffff",
						mixcloud_key: `/genres/${crypto.randomUUID()}/`,
					})
					.returningAll()
					.executeTakeFirstOrThrow();
				const target = {
					key: tag.mixcloud_key ?? "",
					name: "Dub",
					url: "https://www.mixcloud.com/genres/dub/",
				};
				const other = {
					key: "/genres/ambient/",
					name: "Ambient",
					url: "https://www.mixcloud.com/genres/ambient/",
				};
				const remote = new Map<string, MixcloudCloudcastDetails>();
				const failures = new Map<string, MixcloudEditResult>();
				const readErrors = new Map<string, Error>();
				const keepTags = new Set<string>();
				let onEdit: (() => Promise<void>) | undefined;
				const addShow = async (name: string, linked = true) => {
					const show = await database
						.insertInto("shows")
						.values({
							title: name,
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
						.values({ show_id: show.id, tag_id: tag.id })
						.execute();
					const key = `/odr/show-${show.id}/`;
					const cloudcast: MixcloudCloudcastDetails = {
						key,
						name,
						url: `https://www.mixcloud.com${key}`,
						tags: [target, other],
						created_time: "2026-12-16T00:00:00Z",
						updated_time: "2026-12-16T00:00:00Z",
						play_count: 0,
						pictures: { large: "small", "1024wx1024h": "large" },
						slug: `show-${show.id}`,
						audio_length: 60,
					};
					remote.set(key, cloudcast);
					if (linked) {
						await database
							.insertInto("mixcloud_import")
							.values({
								key,
								show_id: show.id,
								imported_at: new Date(),
								mixcloud_tags: JSON.stringify(cloudcast.tags),
							})
							.execute();
					}
					return { id: show.id, key, cloudcast };
				};
				const getCloudcast = mock(async (key: string) => {
					const error = readErrors.get(key);
					if (error) throw error;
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
						// Run one concurrent change during the remote request, before the coordinator's final recheck.
						const callback = onEdit;
						onEdit = undefined;
						await callback?.();
						const failure = failures.get(key);
						if (failure) return failure;
						const cloudcast = remote.get(key);
						if (!cloudcast) throw new Error("Missing test cloudcast");
						if (!keepTags.has(key)) {
							const tags = (edit.tags ?? []).map((name) => ({
								key: `/genres/${encodeURIComponent(name)}/`,
								name,
								url: `https://www.mixcloud.com/genres/${encodeURIComponent(name)}/`,
							}));
							remote.set(key, { ...cloudcast, tags });
						}
						return { success: true, key, providerStatus: 200 };
					},
				);
				const request: CoordinateTagRenameParams["request"] = {
					id: tag.id,
					edit_type: "partial_edit",
					title: newTitle,
					color: "#123456",
				};
				const run = (overrides: Partial<CoordinateTagRenameParams> = {}) =>
					coordinateTagRename({
						database,
						logger,
						request,
						client: { getCloudcast, editCloudcast },
						token: "test-token",
						action: "sync",
						...overrides,
					});
				const readTag = () =>
					database
						.selectFrom("tags")
						.selectAll()
						.where("id", "=", tag.id)
						.executeTakeFirstOrThrow();
				return {
					tag,
					newTitle,
					target,
					other,
					request,
					addShow,
					remote,
					failures,
					readErrors,
					keepTags,
					getCloudcast,
					editCloudcast,
					run,
					readTag,
					setOnEdit: (callback: () => Promise<void>) => {
						onEdit = callback;
					},
				};
			};

			// Partial failure saves no local fields; retry touches only unconfirmed, unchanged links.
			{
				const f = await fixture();
				const a = await f.addShow("A success");
				const b = await f.addShow("B failure");
				await f.addShow("C URL only", false);
				f.failures.set(b.key, {
					success: false,
					reason: "authorization_denied",
					providerStatus: 403,
				});
				const result = await f.run();
				expect(result).toMatchObject({
					status: "needs_attention",
					tag: {
						id: f.tag.id,
						title: f.tag.title,
						mixcloud_key: f.tag.mixcloud_key,
					},
					confirmed: [{ showId: a.id, cloudcastKey: a.key }],
					failures: [
						{
							showId: b.id,
							url: `https://www.mixcloud.com${b.key}`,
							reason: "failed",
						},
					],
				});
				expect(await f.readTag()).toEqual(f.tag);
				expect(f.remote.get(a.key)?.tags.map(({ name }) => name)).toEqual([
					f.newTitle,
					"Ambient",
				]);
				if (result.status !== "needs_attention")
					throw new Error("Expected partial failure");
				f.failures.clear();
				f.getCloudcast.mockClear();
				f.editCloudcast.mockClear();
				expect(
					await f.run({
						confirmed: result.confirmed,
						confirmedForTag: result.tag,
					}),
				).toMatchObject({
					status: "saved",
					tag: {
						title: f.newTitle,
						color: "#123456",
						reviewed: true,
						mixcloud_key: `/genres/${encodeURIComponent(f.newTitle)}/`,
						mixcloud_url: `https://www.mixcloud.com/genres/${encodeURIComponent(f.newTitle)}/`,
					},
				});
				expect(f.editCloudcast.mock.calls.map(([, key]) => key)).toEqual([
					b.key,
				]);
				expect(f.getCloudcast.mock.calls.every(([key]) => key === b.key)).toBe(
					true,
				);
				expect(
					await database
						.selectFrom("show_tags")
						.select("show_id")
						.where("tag_id", "=", f.tag.id)
						.execute(),
				).toHaveLength(3);
			}

			// Rename anyway stays available without a provider client and commits the whole validated edit.
			{
				const f = await fixture();
				await f.addShow("Disconnected");
				expect(
					await f.run({ client: undefined, token: undefined }),
				).toMatchObject({
					status: "needs_attention",
					failures: [{ reason: "unavailable" }],
				});
				expect(
					await f.run({
						action: "rename_anyway",
						client: undefined,
						token: undefined,
					}),
				).toMatchObject({
					status: "saved",
					tag: { title: f.newTitle, color: "#123456" },
				});
				expect(f.getCloudcast).not.toHaveBeenCalled();
				expect(f.editCloudcast).not.toHaveBeenCalled();
			}

			// Color-only and trimmed no-op edits never touch Mixcloud; full edits preserve their clearing semantics.
			{
				const f = await fixture();
				await f.addShow("Local edits");
				expect(
					await f.run({
						request: {
							id: f.tag.id,
							edit_type: "partial_edit",
							color: "#abcdef",
						},
					}),
				).toMatchObject({
					status: "saved",
					tag: {
						title: f.tag.title,
						color: "#abcdef",
						mixcloud_key: f.tag.mixcloud_key,
					},
				});
				expect(
					await f.run({
						request: {
							id: f.tag.id,
							edit_type: "full_edit",
							title: ` ${f.tag.title} `,
							color: "#abcdef",
						},
					}),
				).toMatchObject({
					status: "saved",
					tag: { mixcloud_key: null, mixcloud_url: null },
				});
				expect(f.getCloudcast).not.toHaveBeenCalled();
			}

			// A full rename still matches the old remote identity while saving the new metadata locally.
			{
				const f = await fixture();
				await f.addShow("Full metadata edit");
				// Match the saved key even when the submitted edit replaces the archive's key and URL.
				expect(
					await f.run({
						request: {
							id: f.tag.id,
							edit_type: "full_edit",
							title: f.newTitle,
							color: "#abcdef",
							mixcloud_key: "/genres/replacement/",
							mixcloud_url: "https://www.mixcloud.com/genres/replacement/",
						},
					}),
				).toMatchObject({
					status: "saved",
					tag: {
						title: f.newTitle,
						color: "#abcdef",
						mixcloud_key: `/genres/${encodeURIComponent(f.newTitle)}/`,
						mixcloud_url: `https://www.mixcloud.com/genres/${encodeURIComponent(f.newTitle)}/`,
					},
				});
				expect(f.editCloudcast).toHaveBeenCalledTimes(1);
			}

			// Both normal Edit Tag and title-only PATCH semantics use readback identity for later operations.
			for (const editType of ["full_edit", "partial_edit"] as const) {
				const f = await fixture();
				const show = await f.addShow("Repeated rename");
				const request =
					editType === "full_edit"
						? {
								...f.request,
								edit_type: editType,
								mixcloud_key: f.tag.mixcloud_key ?? "",
								mixcloud_url: f.target.url,
							}
						: { id: f.tag.id, edit_type: editType, title: f.newTitle };
				expect((await f.run({ request })).status).toBe("saved");
				expect(await f.readTag()).toMatchObject({
					mixcloud_key: `/genres/${encodeURIComponent(f.newTitle)}/`,
					mixcloud_url: `https://www.mixcloud.com/genres/${encodeURIComponent(f.newTitle)}/`,
				});
				const nextTitle = `${f.newTitle} again`;
				expect(
					(
						await f.run({
							request: {
								id: f.tag.id,
								edit_type: "partial_edit",
								title: nextTitle,
							},
						})
					).status,
				).toBe("saved");
				expect(f.remote.get(show.key)?.tags.map(({ name }) => name)).toEqual([
					nextTitle,
					"Ambient",
				]);
				const tag = await f.readTag();
				expect(
					await modifyCloudcastTag({
						client: {
							getCloudcast: f.getCloudcast,
							editCloudcast: f.editCloudcast,
						},
						token: "test-token",
						cloudcastKey: show.key,
						change: {
							operation: "delete",
							tag: {
								title: tag.title,
								mixcloud_key: tag.mixcloud_key ?? undefined,
							},
						},
					}),
				).toMatchObject({ status: "confirmed" });
				expect(f.remote.get(show.key)?.tags.map(({ name }) => name)).toEqual([
					"Ambient",
				]);
				expect(f.getCloudcast).toHaveBeenCalledTimes(6);
				expect(f.editCloudcast).toHaveBeenCalledTimes(3);
			}

			// Unusable provider identities must not leave the pre-rename key saved.
			for (const scenario of [
				"absent",
				"ambiguous",
				"inconsistent",
				"owned",
				"legacy_retry",
			] as const) {
				const f = await fixture();
				const key = `/genres/${encodeURIComponent(f.newTitle)}/`;
				const renamedTag = {
					key,
					name: f.newTitle,
					url: `https://www.mixcloud.com${key}`,
				};
				const show = await f.addShow("Identity fallback");
				if (
					show &&
					["absent", "ambiguous", "inconsistent"].includes(scenario)
				) {
					f.remote.set(show.key, {
						...show.cloudcast,
						tags:
							scenario === "absent"
								? [f.other]
								: scenario === "ambiguous"
									? [renamedTag, { ...renamedTag, key: "/genres/ambiguous/" }]
									: [renamedTag],
					});
				}
				if (scenario === "inconsistent") {
					const other = await f.addShow("Other identity");
					f.remote.set(other.key, {
						...other.cloudcast,
						tags: [{ ...renamedTag, key: "/genres/inconsistent/" }],
					});
				}
				if (scenario === "owned") {
					await database
						.insertInto("tags")
						.values({
							title: `Owner ${crypto.randomUUID()}`,
							color: "#ffffff",
							mixcloud_key: key,
						})
						.execute();
				}
				const result = await f.run(
					scenario === "legacy_retry" && show
						? {
								confirmed: [{ showId: show.id, cloudcastKey: show.key }],
								confirmedForTag: {
									title: f.tag.title,
									mixcloud_key: f.tag.mixcloud_key ?? undefined,
								},
							}
						: {},
				);
				expect(result.status).toBe("saved");
				expect(await f.readTag()).toMatchObject({
					title: f.newTitle,
					mixcloud_key: null,
					mixcloud_url: null,
				});
			}

			// Blank/duplicate names and invalid metadata fail before any provider access, including Rename anyway.
			{
				const f = await fixture();
				await f.addShow("Validation");
				await database
					.insertInto("tags")
					.values({ title: f.newTitle, color: "#ffffff" })
					.execute();
				for (const action of ["sync", "rename_anyway"] as const) {
					expect(await f.run({ action })).toEqual({ status: "duplicate" });
					for (const invalid of [
						{ title: " " },
						{ title: "Valid", color: "bad" },
						{ title: "Valid", mixcloud_url: "bad" },
					]) {
						await expect(
							f.run({ action, request: { ...f.request, ...invalid } }),
						).rejects.toThrow();
					}
				}
				expect(f.getCloudcast).not.toHaveBeenCalled();
				expect(await f.readTag()).toEqual(f.tag);
			}

			// Absence is success without inserting a tag; log the Show and old tag identity for manual diagnosis.
			{
				const f = await fixture();
				const show = await f.addShow("Absent remote tag");
				f.remote.set(show.key, { ...show.cloudcast, tags: [f.other] });
				const info = spyOn(logger, "info");
				try {
					expect((await f.run()).status).toBe("saved");
					expect(f.editCloudcast).not.toHaveBeenCalled();
					expect(info).toHaveBeenCalledWith(
						{
							tagId: f.tag.id,
							showId: show.id,
							cloudcastKey: show.key,
							reason: "target_absent",
						},
						expect.stringContaining("remote tag absent"),
					);
				} finally {
					info.mockRestore();
				}
			}

			// Rate limits stop later reads as well as writes; unexpected provider details never reach the result.
			for (const duringRead of [false, true]) {
				const f = await fixture();
				const a = await f.addShow("A limited");
				await f.addShow("B pending");
				if (duringRead)
					f.readErrors.set(
						a.key,
						new MixcloudClientError("cloudcast_failed", 429),
					);
				else
					f.failures.set(a.key, {
						success: false,
						reason: "rate_limited",
						retryAfter: "30",
						providerStatus: 429,
					});
				const result = await f.run();
				expect(result).toMatchObject({
					status: "needs_attention",
					failures: [
						{
							reason: "rate_limited",
							...(duringRead ? {} : { retryAfter: "30" }),
						},
						{ reason: "pending" },
					],
				});
				expect(f.getCloudcast.mock.calls.map(([key]) => key)).toEqual([a.key]);
				expect(JSON.stringify(result)).not.toContain("private-token");
			}
			{
				const f = await fixture();
				const a = await f.addShow("A private read error");
				const b = await f.addShow("B unconfirmed");
				f.readErrors.set(a.key, new Error("private-token"));
				f.keepTags.add(b.key);
				const result = await f.run();
				expect(result).toMatchObject({
					status: "needs_attention",
					failures: [{ reason: "failed" }, { reason: "unconfirmed" }],
				});
				expect(JSON.stringify(result)).not.toContain("private-token");
			}

			// Newly assigned Shows must be included in the next retry before the local name can change.
			{
				const f = await fixture();
				await f.addShow("A original");
				f.setOnEdit(async () => {
					await f.addShow("B new assignment");
				});
				const result = await f.run();
				expect(result).toMatchObject({
					status: "needs_attention",
					failures: [{ title: "B new assignment", reason: "pending" }],
				});
				expect((await f.readTag()).title).toBe(f.tag.title);
				if (result.status !== "needs_attention")
					throw new Error("Expected new target");
				f.editCloudcast.mockClear();
				expect(
					(
						await f.run({
							confirmed: result.confirmed,
							confirmedForTag: result.tag,
						})
					).status,
				).toBe("saved");
				expect(f.editCloudcast).toHaveBeenCalledTimes(1);
			}

			// A changed provider link invalidates a previously confirmed Show on retry.
			{
				const f = await fixture();
				const a = await f.addShow("A confirmed");
				const b = await f.addShow("B failure");
				f.keepTags.add(b.key);
				const result = await f.run();
				if (result.status !== "needs_attention")
					throw new Error("Expected retry");
				const newKey = "/odr/relinked/";
				await database
					.updateTable("mixcloud_import")
					.set({ key: newKey })
					.where("show_id", "=", a.id)
					.execute();
				f.remote.set(newKey, { ...a.cloudcast, key: newKey });
				f.keepTags.clear();
				f.editCloudcast.mockClear();
				expect(
					(
						await f.run({
							confirmed: result.confirmed,
							confirmedForTag: result.tag,
						})
					).status,
				).toBe("saved");
				expect(f.editCloudcast.mock.calls.map(([, key]) => key)).toEqual([
					newKey,
					b.key,
				]);
			}

			// Concurrent identity or duplicate-name changes must not be overwritten after remote success.
			for (const change of ["identity", "duplicate"] as const) {
				const f = await fixture();
				await f.addShow("Concurrent edit");
				f.setOnEdit(async () => {
					if (change === "identity")
						await database
							.updateTable("tags")
							.set({ title: `${f.tag.title} changed` })
							.where("id", "=", f.tag.id)
							.execute();
					else
						await database
							.insertInto("tags")
							.values({ title: f.newTitle, color: "#ffffff" })
							.execute();
				});
				expect(await f.run()).toEqual({
					status: change === "identity" ? "stale" : "duplicate",
				});
				expect((await f.readTag()).color).toBe("#ffffff");
				if (change === "identity") {
					f.getCloudcast.mockClear();
					expect(
						await f.run({
							confirmedForTag: {
								title: f.tag.title,
								mixcloud_key: f.tag.mixcloud_key ?? "",
							},
						}),
					).toEqual({ status: "stale" });
					expect(f.getCloudcast).not.toHaveBeenCalled();
				}
			}

			// Local database errors propagate, preserving the tag even if the remote rename already succeeded.
			{
				const f = await fixture();
				await f.addShow("Local failure");
				await sql`CREATE FUNCTION reject_tag_rename() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'local rename failed'; END $$`.execute(
					database,
				);
				await sql`CREATE TRIGGER reject_tag_rename BEFORE UPDATE ON tags FOR EACH ROW EXECUTE FUNCTION reject_tag_rename()`.execute(
					database,
				);
				await expect(f.run()).rejects.toThrow("local rename failed");
				expect(await f.readTag()).toEqual(f.tag);
				await sql`DROP TRIGGER reject_tag_rename ON tags`.execute(database);
				expect(
					await f.run({ request: { ...f.request, id: 2147483647 } }),
				).toEqual({ status: "not_found" });
				expect(
					await f.run({
						request: { ...f.request, id: Number.MAX_SAFE_INTEGER },
					}),
				).toEqual({ status: "not_found" });
			}
		} finally {
			await sql`DROP SCHEMA IF EXISTS ${sql.id(schema)} CASCADE`.execute(
				database,
			);
			await database.destroy();
			await app.close();
		}
	},
	30000,
);

import { describe, expect, spyOn, test } from "bun:test";
import Fastify from "fastify";
import { Kysely, PostgresDialect } from "kysely";
import { adminRoutes } from "../../src/admin/admin.js";
import { mixcloudImportRoutes } from "../../src/admin/routes/mixcloud-imports/index.js";
import type { Database, MixcloudImportTable } from "../../src/db/types.js";
import { MIXCLOUD_PARSER_VERSION } from "../../src/utils/index.js";

const timestamp = new Date("2026-09-01T12:00:00Z");
const emptyParserFields: Pick<
	MixcloudImportTable,
	| "derived_title"
	| "derived_date"
	| "decoded_djs"
	| "parser_version"
	| "parser_key"
	| "date_source"
> = {
	derived_title: null,
	derived_date: null,
	decoded_djs: null,
	parser_version: null,
	parser_key: null,
	date_source: null,
};
const rows = [
	{
		...emptyParserFields,
		id: 1,
		decoded_djs_exist: true,
		missing_djs: [] as string[],
		excluded_from_import: false,
		data_changed: true,
		mixcloud_tags: [{ key: "/genres/experimental/", name: "ExPeRiMeNtAl" }],
		key: "/odr/show/",
		url: "https://www.mixcloud.com/odr/show/",
		name: "Source show",
		created_time: timestamp,
		image_small: "https://example.test/small.jpg",
		image_large: "https://example.test/large.jpg",
		show_id: 10,
		imported_at: timestamp,
		show_name: "Show",
		duration: 3600,
		linked_djs: [
			{ id: 2, title: "DJ Two" },
			{ id: 9, title: "DJ Nine" },
		],
		linked_tags: [{ tag_id: 3 }, { tag_id: 5 }],
	},
	{
		...emptyParserFields,
		id: 2,
		decoded_djs_exist: true,
		missing_djs: [] as string[],
		excluded_from_import: false,
		data_changed: false,
		mixcloud_tags: null,
		key: "/odr/pending/",
		url: null,
		name: null,
		created_time: null,
		image_small: null,
		image_large: null,
		show_id: null,
		imported_at: null,
		show_name: null,
		duration: null,
		linked_djs: [],
		linked_tags: [],
	},
];
// Compile and execute the actual Kysely query through a controlled PostgreSQL driver.
const database = (result: typeof rows, fail = false, queries: string[] = []) =>
	new Kysely<Database>({
		dialect: new PostgresDialect({
			pool: {
				connect: async () => ({
					query: async (sql: string) => {
						queries.push(sql);
						if (fail) throw new Error("offline");
						return { rows: result };
					},
					release: () => {},
				}),
				end: async () => {},
			} as never,
		}),
	});

describe("Mixcloud import list", () => {
	for (const dateSource of ["title", "created_time"] as const) {
		test(`returns stored parser suggestions with ${dateSource} date source`, async () => {
			const suggestions = {
				derived_title: "Extracted show",
				derived_date: timestamp,
				decoded_djs: ["Caroline", "Ethan"],
				parser_version: 1,
				parser_key: "common-comma-date",
				date_source: dateSource,
			};
			const queries: string[] = [];
			const db = database([{ ...rows[1], ...suggestions }], false, queries);
			const app = Fastify();
			try {
				await app.register(mixcloudImportRoutes(db));
				const response = await app.inject("/mixcloud-imports");
				expect(response.statusCode).toBe(200);
				expect(response.json()).toEqual([
					{
						id: 2,
						decoded_djs_exist: true,
						excluded_from_import: false,
						data_changed: false,
						key: "/odr/pending/",
						djs: [],
						dj_names: [],
						tags: [],
						...suggestions,
						derived_date: timestamp.toISOString(),
					},
				]);
				for (const field of Object.keys(suggestions)) {
					expect(queries[0]).toContain(`"mixcloud_import"."${field}"`);
				}
			} finally {
				await app.close();
				await db.destroy();
			}
		});
	}
	test("preserves partial parser results, empty DJ arrays, and scaffold version zero", async () => {
		const db = database([
			{
				...rows[1],
				derived_title: "Partial show",
				decoded_djs: [],
				parser_version: 0,
			},
		]);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject("/mixcloud-imports");
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual([
				{
					id: 2,
					decoded_djs_exist: true,
					excluded_from_import: false,
					data_changed: false,
					key: "/odr/pending/",
					djs: [],
					dj_names: [],
					tags: [],
					derived_title: "Partial show",
					decoded_djs: [],
					parser_version: 0,
				},
			]);
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	test("logs fetch pages, save progress, and commit completion", async () => {
		const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
			Response.json({
				data: [
					{
						key: "/source/",
						url: "https://example.test/source",
						name: "Ethan - Side A, April 6, 2020",
						created_time: "2026-09-01T12:00:00Z",
						updated_time: "2026-09-01T12:00:00Z",
						play_count: 0,
						slug: "source",
						audio_length: 3600,
						pictures: { large: "small", "1024wx1024h": "large" },
						tags: [],
					},
				],
			}),
		);
		const logs: string[] = [];
		const db = database([]);
		const app = Fastify({
			logger: {
				stream: {
					write: (line: string) => {
						logs.push(JSON.parse(line).msg);
					},
				},
			},
		});
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject({
				method: "POST",
				url: "/refresh-mixcloud",
			});
			expect(response.statusCode).toBe(200);
			const messages = logs.join("\n");
			for (const text of [
				"fetching page 1",
				"page 1 response -- status: 200",
				"page 1 validated -- records: 1",
				`parsing completed -- 1/1 matched, 0 unmatched or excluded, parser version: ${MIXCLOUD_PARSER_VERSION}`,
				"saving started -- 1 cloudcasts",
				"saving progress -- 1/1",
				"completed -- committed 1 cloudcasts",
			])
				expect(messages).toContain(text);
		} finally {
			fetchMock.mockRestore();
			await app.close();
			await db.destroy();
		}
	});
	for (const invalidSource of [false, true]) {
		test(`refresh fails atomically on ${invalidSource ? "invalid source" : "database failure"}`, async () => {
			const source = {
				key: "/source/",
				url: "https://example.test/source",
				name: "Source",
				created_time: "2026-09-01T12:00:00Z",
				updated_time: "2026-09-01T12:00:00Z",
				play_count: 0,
				slug: "source",
				audio_length: 3600,
				pictures: { large: "small", "1024wx1024h": "large" },
				tags: [],
			};
			const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
				Response.json({
					data: [invalidSource ? { key: "/invalid/" } : source],
				}),
			);
			const queries: string[] = [];
			const db = database([], true, queries);
			const app = Fastify();
			try {
				await app.register(mixcloudImportRoutes(db));
				const response = await app.inject({
					method: "POST",
					url: "/refresh-mixcloud",
				});
				expect(response.statusCode).toBe(500);
				expect(response.json().error).toContain(
					invalidSource
						? "could not be fetched or validated"
						: "could not be saved",
				);
				expect(response.json().error).toContain("No changes were saved");
				expect(queries.length > 0).toBe(!invalidSource);
			} finally {
				fetchMock.mockRestore();
				await app.close();
				await db.destroy();
			}
		});
	}

	for (const role of [undefined, "user", "editor", "admin"] as const) {
		test(`refresh enforces admin access: ${role ?? "anonymous"}`, async () => {
			const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
				Response.json({ data: [] }),
			);
			const queries: string[] = [];
			const db = database([], false, queries);
			const app = Fastify();
			try {
				await app.register(
					adminRoutes(
						{
							api: {
								getSession: async () => (role ? { user: { role } } : null),
							},
						} as never,
						db,
					),
				);
				const response = await app.inject({
					method: "POST",
					url: "/api/admin/refresh-mixcloud",
				});
				expect(response.statusCode).toBe(
					role === "admin" || role === "editor" ? 200 : role ? 403 : 401,
				);
				expect(response.json()).toEqual(
					role === "admin" || role === "editor"
						? { status: "ok" }
						: { error: role === "user" ? "Forbidden" : "Unauthorized" },
				);
				expect(
					queries.some((query) => query.includes("mixcloud_refresh_state")),
				).toBe(role === "admin" || role === "editor");
				expect(fetchMock).toHaveBeenCalledTimes(
					role === "admin" || role === "editor" ? 1 : 0,
				);
			} finally {
				fetchMock.mockRestore();
				await app.close();
				await db.destroy();
			}
		});
	}

	test("refresh returns a generic upstream failure without database access", async () => {
		const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
			new Response("offline", { status: 503 }),
		);
		const queries: string[] = [];
		const db = database([], false, queries);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject({
				method: "POST",
				url: "/refresh-mixcloud",
			});
			expect(response.statusCode).toBe(500);
			expect(response.json().error).toContain(
				"could not be fetched or validated",
			);
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(queries).toEqual([]);
		} finally {
			fetchMock.mockRestore();
			await app.close();
			await db.destroy();
		}
	});

	test("returns linked details and preserves unimported records using distinct correlated relationships", async () => {
		const queries: string[] = [];
		const db = database(rows, false, queries);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject("/mixcloud-imports");
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual([
				{
					id: 1,
					decoded_djs_exist: true,
					excluded_from_import: false,
					data_changed: true,
					mixcloud_tags: rows[0].mixcloud_tags,
					key: "/odr/show/",
					url: rows[0].url,
					name: rows[0].name,
					created_time: timestamp.toISOString(),
					image_small: rows[0].image_small,
					image_large: rows[0].image_large,
					show_id: 10,
					imported_at: timestamp.toISOString(),
					show_name: "Show",
					duration: 3600,
					djs: [2, 9],
					dj_names: ["DJ Two", "DJ Nine"],
					tags: [3, 5],
				},
				{
					id: 2,
					decoded_djs_exist: true,
					excluded_from_import: false,
					data_changed: false,
					key: "/odr/pending/",
					djs: [],
					dj_names: [],
					tags: [],
				},
			]);
			expect(queries[0]).toContain('"mixcloud_import"."duration"');
			expect(queries[0]).not.toContain('"shows"."duration"');
			expect(queries[0]).toContain('left join "shows"');
			expect(queries[0]).toContain('select distinct "djs"."id", "djs"."title"');
			expect(queries[0]).toContain('select distinct "tag_id"');
			expect(queries[0]).toContain(
				'"show_djs"."show_id" = "mixcloud_import"."show_id"',
			);
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	test("returns source metadata for pending imports", async () => {
		const db = database([
			{
				...rows[0],
				show_id: null,
				imported_at: null,
				show_name: null,
				linked_djs: [],
				linked_tags: [],
			},
		]);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject("/mixcloud-imports");
			expect(response.statusCode).toBe(200);
			expect(response.json()[0]).toEqual({
				id: 1,
				decoded_djs_exist: true,
				excluded_from_import: false,
				data_changed: true,
				mixcloud_tags: rows[0].mixcloud_tags,
				key: rows[0].key,
				url: rows[0].url,
				name: rows[0].name,
				created_time: timestamp.toISOString(),
				duration: 3600,
				image_small: rows[0].image_small,
				image_large: rows[0].image_large,
				djs: [],
				dj_names: [],
				tags: [],
			});
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	test("returns an empty array", async () => {
		const db = database([]);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			expect((await app.inject("/mixcloud-imports")).json()).toEqual([]);
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	test("returns a generic database failure", async () => {
		const db = database([], true);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject("/mixcloud-imports");
			expect(response.statusCode).toBe(500);
			expect(response.json()).toEqual({ error: "Internal Server Error" });
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	test("rejects anonymous and Basic Auth requests", async () => {
		const db = database([]);
		const app = Fastify();
		try {
			await app.register(
				adminRoutes({ api: { getSession: async () => null } } as never, db),
			);
			expect((await app.inject("/api/admin/mixcloud-imports")).statusCode).toBe(
				401,
			);
			expect(
				(
					await app.inject({
						url: "/api/admin/mixcloud-imports",
						headers: {
							authorization: `Basic ${Buffer.from("admin:admin").toString("base64")}`,
						},
					})
				).statusCode,
			).toBe(401);
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	test("rejects non-admin sessions", async () => {
		const db = database([]);
		const app = Fastify();
		try {
			await app.register(
				adminRoutes(
					{
						api: { getSession: async () => ({ user: { role: "user" } }) },
					} as never,
					db,
				),
			);
			expect((await app.inject("/api/admin/mixcloud-imports")).statusCode).toBe(
				403,
			);
		} finally {
			await app.close();
			await db.destroy();
		}
	});
});

describe("Mixcloud import status", () => {
	test("counts only pending rows with complete title-sourced suggestions", async () => {
		const ready = {
			...rows[1],
			derived_title: "Show",
			derived_date: timestamp,
			decoded_djs: ["DJ"],
			parser_version: 1,
			parser_key: "test",
			date_source: "title" as const,
		};
		const queries: string[] = [];
		const db = database(
			[
				ready,
				{ ...ready, decoded_djs_exist: false },
				{ ...ready, date_source: "created_time" },
				rows[1],
				{ ...ready, show_id: 10 },
				{ ...ready, excluded_from_import: true, missing_djs: ["Excluded DJ"] },
			],
			false,
			queries,
		);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject("/mixcloud-import/status");
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual({
				auto_parsed: 1,
				data_changed: 0,
				unparsable: 3,
				missing_djs: [],
			});
			expect(queries[0]).toContain("unnest(mixcloud_import.decoded_djs)");
			expect(queries[0]).toContain(
				"lower(trim(djs.title)) = lower(trim(parsed.name))",
			);
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	test("combines missing names across review reasons and excludes imported rows", async () => {
		const queries: string[] = [];
		const db = database(
			[
				{ ...rows[1], missing_djs: [" Zed ", "Alice", " "] },
				{
					...rows[1],
					date_source: "created_time",
					missing_djs: ["alice", "Bob", "zed"],
				},
				{ ...rows[0], missing_djs: ["Imported DJ"] },
			],
			false,
			queries,
		);
		const app = Fastify();
		try {
			await app.register(mixcloudImportRoutes(db));
			const response = await app.inject("/mixcloud-import/status");
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual({
				auto_parsed: 0,
				data_changed: 1,
				unparsable: 2,
				missing_djs: ["Alice", "Bob", "Zed"],
			});
			expect(queries[0]).not.toContain('where "show_id" is null');
			expect(queries[0]).toContain('order by "mixcloud_import"."id"');
			expect(queries[0]).toContain("trim(parsed.name) <> ''");
			expect(queries[0]).toContain("WITH ORDINALITY");
		} finally {
			await app.close();
			await db.destroy();
		}
	});
	for (const fail of [false, true]) {
		test(`handles ${fail ? "database failure" : "empty database"}`, async () => {
			const db = database([], fail);
			const app = Fastify();
			try {
				await app.register(mixcloudImportRoutes(db));
				const response = await app.inject("/mixcloud-import/status");
				expect(response.statusCode).toBe(fail ? 500 : 200);
				expect(response.json()).toEqual(
					fail
						? { error: "Internal Server Error" }
						: {
								auto_parsed: 0,
								unparsable: 0,
								data_changed: 0,
								missing_djs: [],
							},
				);
			} finally {
				await app.close();
				await db.destroy();
			}
		});
	}
	for (const role of [undefined, "user", "editor", "admin"] as const) {
		test(`requires admin access for status: ${role ?? "anonymous"}`, async () => {
			const queries: string[] = [];
			const db = database([], false, queries);
			const app = Fastify();
			try {
				await app.register(
					adminRoutes(
						{
							api: {
								getSession: async () => (role ? { user: { role } } : null),
							},
						} as never,
						db,
					),
				);
				const response = await app.inject("/api/admin/mixcloud-import/status");
				expect(response.statusCode).toBe(
					role === "admin" || role === "editor" ? 200 : role ? 403 : 401,
				);
				if (role !== "admin" && role !== "editor")
					expect(queries).toHaveLength(0);
			} finally {
				await app.close();
				await db.destroy();
			}
		});
	}
});

describe("Mixcloud exclusion", () => {
	for (const scenario of [
		"success",
		"missing",
		"failure",
		"invalid",
	] as const) {
		test(scenario, async () => {
			const queries: string[] = [];
			const db = database(
				scenario === "missing"
					? []
					: [{ ...rows[1], excluded_from_import: true }],
				scenario === "failure",
				queries,
			);
			const app = Fastify();
			try {
				await app.register(mixcloudImportRoutes(db));
				const response = await app.inject({
					method: "PATCH",
					url: "/mixcloud-import/exclusion",
					payload: {
						id: 2,
						excluded_from_import: scenario === "invalid" ? "true" : true,
					},
				});
				expect(response.statusCode).toBe(
					{ success: 200, missing: 404, failure: 500, invalid: 400 }[scenario],
				);
				if (scenario === "success") {
					expect(response.json().excluded_from_import).toBe(true);
					expect(queries[0]).toContain('"show_id" is null');
				}
				if (scenario === "invalid") expect(queries).toHaveLength(0);
			} finally {
				await app.close();
				await db.destroy();
			}
		});
	}
});

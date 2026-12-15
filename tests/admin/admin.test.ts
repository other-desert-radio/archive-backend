import { afterEach, describe, expect, test } from "bun:test";
import Fastify from "fastify";
import sharp from "sharp";
import { adminRoutes } from "../../src/admin/admin.js";
import { buildApp } from "../../src/app.js";
import { tagColorSettingsQuery } from "../fixtures/tag-color-settings.js";
import { multipartPayload } from "./multipart-test-utils.js";

const testAuth = {
	api: {
		getSession: async () => null,
	},
	handler: async () => new Response(null, { status: 404 }),
} as never;

const adminSession = {
	api: {
		getSession: async () => ({
			user: { id: "admin-user", role: "admin" },
		}),
	},
} as never;

const testDatabase = {
	selectFrom: (table: string) => {
		const rows = {
			djs: [
				{
					id: 1,
					createdAt: new Date("2026-01-01T00:00:00.000Z"),
					title: "DJ One",
					bio: "<p>Bio</p>",
					image_small: null,
					image_large: null,
					socials: "<p>@dj-one</p>",
				},
			],
			shows: [
				{
					id: 10,
					createdAt: new Date("2026-01-02T00:00:00.000Z"),
					title: "Show One",
					date: new Date("2026-01-01T00:00:00.000Z"),
					duration: 3600,
					image: null,
					mixcloud_image_small: "https://example.com/small.jpg",
					mixcloud_image_large: "https://example.com/large.jpg",
					url: "https://example.com/show-one",
				},
			],
			show_djs: [{ dj_id: 1, show_id: 10 }],
			dj_tags: [{ dj_id: 1, tag_id: 20 }],
			show_tags: [{ dj_id: 1, tag_id: 21 }],
			tags: [{ title: "Dance" }, { title: "Techno" }],
		}[table as "djs" | "shows" | "tags" | "show_djs" | "dj_tags" | "show_tags"];
		let joined = false;

		type TestQuery = {
			select: () => TestQuery;
			innerJoin: () => TestQuery;
			orderBy: () => TestQuery;
			execute: () => Promise<unknown[]>;
		};

		const query: TestQuery = {
			select: () => query,
			innerJoin: () => {
				joined = true;
				return query;
			},
			orderBy: () => query,
			execute: async () => (joined ? [{ dj_id: 1, tag_id: 21 }] : (rows ?? [])),
		};

		return query;
	},
} as never;

const createTagsDatabase = {
	selectFrom: (table: string) =>
		table === "tag_color_settings"
			? tagColorSettingsQuery()
			: {
					select: () => ({ execute: async () => [] }),
				},
	insertInto: () => {
		let values: {
			title: string;
			color: string;
			reviewed: boolean;
		};
		let nextId = 1;
		const builder = {
			values: (input: typeof values) => {
				values = input;
				return builder;
			},
			onConflict: () => builder,
			returning: () => builder,
			executeTakeFirst: async () => builder.executeTakeFirstOrThrow(),
			executeTakeFirstOrThrow: async () => ({ id: nextId++, ...values }),
		};
		return builder;
	},
} as never;

const apps = [] as ReturnType<typeof buildApp>[];

afterEach(async () => {
	for (const app of apps.splice(0)) {
		await app.close();
	}
});

describe("admin route boundary", () => {
	test("serves the public UI and its built assets at the root", async () => {
		const app = buildApp(testAuth);
		apps.push(app);
		const response = await app.inject("/");
		expect(response.statusCode).toBe(200);
		const asset = response.body.match(/src="([^"]+\.js)"/)?.[1];
		expect(asset).toStartWith("/assets/");
		const script = await app.inject(asset ?? "/missing-script.js");
		expect(script.statusCode).toBe(200);
		expect(script.headers["content-type"]).toContain("application/javascript");
		expect((await app.inject("/missing-asset.js")).statusCode).toBe(404);
	});

	test("keeps health public", async () => {
		const app = buildApp(testAuth);
		apps.push(app);

		const response = await app.inject({ method: "GET", url: "/health" });

		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual({ status: "ok" });
	});

	test("rejects protected admin requests without a session", async () => {
		const app = buildApp(testAuth);
		apps.push(app);

		const apiResponse = await app.inject({
			method: "GET",
			url: "/api/admin",
		});
		const uiResponse = await app.inject({ method: "GET", url: "/" });

		expect(apiResponse.statusCode).toBe(401);
		expect(apiResponse.json()).toEqual({ error: "Unauthorized" });
		expect(uiResponse.statusCode).toBe(200);
	});

	test("does not accept Basic credentials or challenge browser authentication", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(testAuth));
		const response = await app.inject({
			method: "GET",
			url: "/api/admin",
			headers: {
				authorization: `Basic ${Buffer.from("admin:secret").toString("base64")}`,
			},
		});
		expect(response.statusCode).toBe(401);
		expect(response.headers["www-authenticate"]).toBeUndefined();
		await app.close();
	});
	test("allows editors to manage archive data but denies every account-management endpoint", async () => {
		const app = Fastify({ logger: false });
		await app.register(
			adminRoutes(
				{
					api: {
						getSession: async () => ({
							user: {
								id: "editor-user",
								role: "editor",
								mustChangePassword: false,
							},
						}),
					},
				} as never,
				testDatabase,
			),
		);
		expect(
			(await app.inject({ method: "GET", url: "/api/admin/djs" })).statusCode,
		).toBe(200);
		expect(
			(
				await app.inject({
					method: "POST",
					url: "/api/admin/validate-tags",
					payload: { tags: ["dance"] },
				})
			).statusCode,
		).toBe(200);
		for (const [method, url] of [
			["GET", "/users"],
			["POST", "/create-user"],
			["POST", "/modify-user-role"],
			["POST", "/reset-user-password"],
			["POST", "/remove-user"],
		] as const) {
			const response = await app.inject({ method, url: `/api/admin${url}` });
			expect(response.statusCode).toBe(403);
			expect(response.json()).toEqual({ error: "Forbidden" });
		}
		await app.close();
	});
	test("blocks archive access until a temporary password is replaced", async () => {
		const app = Fastify({ logger: false });
		await app.register(
			adminRoutes(
				{
					api: {
						getSession: async () => ({
							user: {
								id: "temporary-user",
								role: "admin",
								mustChangePassword: true,
							},
						}),
					},
				} as never,
				testDatabase,
			),
		);
		const response = await app.inject({ method: "GET", url: "/api/admin/djs" });
		expect(response.statusCode).toBe(403);
		expect(response.json()).toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
		expect((await app.inject({ method: "GET", url: "/" })).statusCode).toBe(
			200,
		);
		await app.close();
	});
	test("rejects admin requests without a Better Auth session", async () => {
		const app = Fastify({ logger: false });
		await app.register(
			adminRoutes({
				api: {
					getSession: async () => null,
				},
			} as never),
		);

		const response = await app.inject({
			method: "GET",
			url: "/api/admin",
		});

		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: "Unauthorized" });

		const uiResponse = await app.inject({
			method: "GET",
			url: "/",
		});

		expect(uiResponse.statusCode).toBe(200);
		expect(uiResponse.body).toContain("<title>ODR Admin</title>");

		await app.close();
	});

	test("allows admin requests with a Better Auth session", async () => {
		const app = Fastify({ logger: false });
		await app.register(
			adminRoutes({
				api: {
					getSession: async () => ({
						user: { id: "admin-user", role: "admin" },
					}),
				},
			} as never),
		);

		const response = await app.inject({
			method: "GET",
			url: "/api/admin",
		});

		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual({ status: "admin api boundary ready" });

		const uiResponse = await app.inject({
			method: "GET",
			url: "/",
		});

		expect(uiResponse.statusCode).toBe(200);
		expect(uiResponse.body).toContain("<title>ODR Admin</title>");

		await app.close();
	});

	test("rejects an authenticated unknown role", async () => {
		const app = Fastify({ logger: false });
		await app.register(
			adminRoutes({
				api: {
					getSession: async () => ({
						user: { id: "regular-user", role: "user" },
					}),
				},
			} as never),
		);

		const response = await app.inject({
			method: "GET",
			url: "/api/admin",
		});

		expect(response.statusCode).toBe(403);
		expect(response.json()).toEqual({ error: "Forbidden" });

		await app.close();
	});

	test("returns DJs with relationship IDs", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, testDatabase));

		const response = await app.inject({
			method: "GET",
			url: "/api/admin/djs",
		});

		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual([
			{
				id: 1,
				createdAt: "2026-01-01T00:00:00.000Z",
				title: "DJ One",
				bio: "<p>Bio</p>",
				socials: "<p>@dj-one</p>",
				shows: [10],
				tags: [20, 21],
				directTags: [20],
			},
		]);

		await app.close();
	});

	test("returns shows with relationship IDs", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, testDatabase));

		const response = await app.inject({
			method: "GET",
			url: "/api/admin/shows",
		});

		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual([
			{
				id: 10,
				createdAt: "2026-01-02T00:00:00.000Z",
				title: "Show One",
				image: "https://example.com/large.jpg",
				mixcloud_image_small: "https://example.com/small.jpg",
				mixcloud_image_large: "https://example.com/large.jpg",
				date: "2026-01-01T00:00:00.000Z",
				duration: 3600,
				djs: [1],
				tags: [],
				url: "https://example.com/show-one",
			},
		]);

		await app.close();
	});

	test("returns a server error when shows cannot be loaded", async () => {
		const failingDatabase = {
			selectFrom: () => {
				throw new Error("database unavailable");
			},
		} as never;
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, failingDatabase));

		const response = await app.inject({
			method: "GET",
			url: "/api/admin/shows",
		});

		expect(response.statusCode).toBe(500);
		expect(response.json()).toEqual({ error: "Internal Server Error" });

		await app.close();
	});

	test("returns a server error when DJs cannot be loaded", async () => {
		const failingDatabase = {
			selectFrom: () => {
				throw new Error("database unavailable");
			},
		} as never;
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, failingDatabase));

		const response = await app.inject({
			method: "GET",
			url: "/api/admin/djs",
		});

		expect(response.statusCode).toBe(500);
		expect(response.json()).toEqual({ error: "Internal Server Error" });

		await app.close();
	});

	test("returns optional Mixcloud metadata for authenticated tag requests", async () => {
		const tagsDatabase = {
			selectFrom: () => {
				const query = {
					select: () => query,
					orderBy: () => query,
					execute: async () => [
						{
							id: 1,
							createdAt: new Date("2026-01-01T00:00:00.000Z"),
							title: "Experimental",
							color: "#123456",
							reviewed: true,
							mixcloud_key: "/genres/experimental/",
							mixcloud_url: "https://www.mixcloud.com/genres/experimental/",
						},
						{
							id: 2,
							createdAt: new Date("2026-01-01T00:00:00.000Z"),
							title: "Ambient",
							color: "#654321",
							reviewed: false,
							mixcloud_key: null,
							mixcloud_url: null,
						},
					],
				};
				return query;
			},
		} as never;
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, tagsDatabase));

		const response = await app.inject({
			method: "GET",
			url: "/api/admin/tags",
		});

		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual([
			{
				id: 1,
				title: "Experimental",
				color: "#123456",
				reviewed: true,
				mixcloud_key: "/genres/experimental/",
				mixcloud_url: "https://www.mixcloud.com/genres/experimental/",
			},
			{
				id: 2,
				title: "Ambient",
				color: "#654321",
				reviewed: false,
			},
		]);

		await app.close();
	});

	test("validates tags for an authenticated admin", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, testDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/validate-tags",
			payload: { tags: [" dance ", "new tag"] },
		});

		expect(response.statusCode).toBe(200);
		expect(response.json()).toEqual({
			valid: ["dance"],
			invalid: ["new tag"],
		});

		await app.close();
	});

	test("rejects an invalid tag-validation body", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, testDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/validate-tags",
			payload: { tags: "dance" },
		});

		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({
			error: "invalid request body, expected array of strings",
		});

		await app.close();
	});

	test("returns a server error when tags cannot be loaded", async () => {
		const failingDatabase = {
			selectFrom: () => {
				throw new Error("database unavailable");
			},
		} as never;
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, failingDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/validate-tags",
			payload: { tags: ["dance"] },
		});

		expect(response.statusCode).toBe(500);
		expect(response.json()).toEqual({ error: "Internal Server Error" });

		await app.close();
	});

	test("protects tag validation from unauthenticated users", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(testAuth, testDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/validate-tags",
			payload: { tags: ["dance"] },
		});

		expect(response.statusCode).toBe(401);
		expect(response.json()).toEqual({ error: "Unauthorized" });

		await app.close();
	});

	test("protects tag validation from unknown roles", async () => {
		const app = Fastify({ logger: false });
		await app.register(
			adminRoutes(
				{
					api: {
						getSession: async () => ({
							user: { id: "regular-user", role: "user" },
						}),
					},
				} as never,
				testDatabase,
			),
		);

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/validate-tags",
			payload: { tags: ["dance"] },
		});

		expect(response.statusCode).toBe(403);
		expect(response.json()).toEqual({ error: "Forbidden" });

		await app.close();
	});

	test("creates a DJ without tags", async () => {
		const createDatabase = {
			transaction: () => ({
				execute: async (callback: (transaction: never) => Promise<unknown>) =>
					callback({
						selectFrom: () => ({
							select: () => ({ execute: async () => [] }),
						}),
						insertInto: () => {
							const builder = {
								values: () => builder,
								onConflict: () => builder,
								returning: () => builder,
								executeTakeFirst: async () => builder.executeTakeFirstOrThrow(),
								executeTakeFirstOrThrow: async () => ({ id: 42 }),
								execute: async () => [],
							};
							return builder;
						},
					} as never),
			}),
		} as never;
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, createDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-dj",
			...(await multipartPayload({
				title: " DJ New ",
				bio: "First line\nSecond line",
				socials: " @dj-new ",
				showTitle: " Late Night Session ",
				showDescription: " A late-night broadcast ",
				image: new File(
					[
						await sharp({
							create: {
								width: 10,
								height: 10,
								channels: 3,
								background: { r: 40, g: 50, b: 60 },
							},
						})
							.webp()
							.toBuffer(),
					],
					"dj.webp",
					{ type: "image/webp" },
				),
			})),
		});

		expect(response.statusCode).toBe(201);
		expect(response.json()).toEqual({
			id: 42,
			title: "DJ New",
			bio: "<p>First line<br />Second line</p>",
			image_small: "/api/admin/djs/42/image/small",
			image_large: "/api/admin/djs/42/image/large",
			socials: "<p>@dj-new</p>",
			showTitle: "Late Night Session",
			showDescription: "A late-night broadcast",
			shows: [],
			tags: [],
		});

		await app.close();
	});

	test("rejects a structurally invalid DJ creation request", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, testDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-dj",
			...(await multipartPayload({ bio: "Bio" })),
		});

		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({ error: "Validation error" });

		await app.close();
	});

	test("rejects a DJ creation request with empty fields", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, testDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-dj",
			...(await multipartPayload({ title: "", bio: "" })),
		});

		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({
			error: "Validation error",
		});

		await app.close();
	});

	test("creates an autogenerated tag as unreviewed", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, createTagsDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-tag",
			payload: { title: "Dance" },
		});

		expect(response.statusCode).toBe(201);
		expect(response.json()).toMatchObject({
			title: "Dance",
			reviewed: false,
		});
		expect(response.json().color).toMatch(/^#[0-9a-f]{6}$/);

		await app.close();
	});

	test("creates an explicitly colored tag as reviewed", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, createTagsDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-tag",
			payload: { title: "Dance", color: "#ABC123" },
		});

		expect(response.statusCode).toBe(201);
		expect(response.json()).toMatchObject({
			title: "Dance",
			color: "#ABC123",
			reviewed: true,
		});

		await app.close();
	});

	test("creates a tag with optional Mixcloud metadata", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, createTagsDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-tag",
			payload: {
				title: "Experimental",
				mixcloud_key: "/genres/experimental/",
				mixcloud_url: "https://www.mixcloud.com/genres/experimental/",
			},
		});

		expect(response.statusCode).toBe(201);
		expect(response.json()).toMatchObject({
			title: "Experimental",
			mixcloud_key: "/genres/experimental/",
			mixcloud_url: "https://www.mixcloud.com/genres/experimental/",
		});

		await app.close();
	});

	test("rejects a create-tag request with an invalid hex color", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, createTagsDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-tag",
			payload: { title: "Dance", color: "magenta" },
		});

		expect(response.statusCode).toBe(400);
		expect(response.json()).toEqual({ error: "Validation error" });

		await app.close();
	});

	test("creates a batch of tags", async () => {
		const app = Fastify({ logger: false });
		await app.register(adminRoutes(adminSession, createTagsDatabase));

		const response = await app.inject({
			method: "POST",
			url: "/api/admin/create-tags",
			payload: [{ title: "Dance" }, { title: "House", color: "#123456" }],
		});

		expect(response.statusCode).toBe(201);
		expect(response.json()).toEqual([
			expect.objectContaining({ title: "Dance", reviewed: false }),
			expect.objectContaining({
				title: "House",
				color: "#123456",
				reviewed: true,
			}),
		]);

		await app.close();
	});
});

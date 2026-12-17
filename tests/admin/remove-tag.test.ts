import { describe, expect, mock, test } from "bun:test";
import Fastify from "fastify";
import { adminRoutes } from "../../src/admin/admin.js";
import type { MixcloudIntegration } from "../../src/admin/routes/mixcloud/types.js";
import {
	readTagDeletionRetry,
	signTagDeletionRetry,
} from "../../src/admin/routes/tags/tag-deletion-retry-token.js";

const secret = "tag-deletion-test-secret";

const setup = async (
	role: string | null = "admin",
	fail = false,
	shows = [
		{
			id: 5,
			title: "Z",
			mixcloud_url: null,
			mixcloud_key: null as string | null,
		},
		{
			id: 4,
			title: "Z",
			mixcloud_url: null,
			mixcloud_key: null as string | null,
		},
	],
	integration?: MixcloudIntegration,
) => {
	let removed = false;
	const database = {
		transaction: () => ({
			execute: async (
				work: (transaction: unknown) => Promise<unknown>,
			): Promise<unknown> => work(database),
		}),
		selectFrom: (table: string) => {
			let inherited = false;
			let includesKey = false;
			let id = 0;
			const query = {
				select: (columns: string[]) => {
					includesKey = columns.includes("mixcloud_key");
					return query;
				},
				leftJoin: (table: string, left: string, right: string) => {
					expect([table, left, right]).toEqual([
						"mixcloud_import",
						"mixcloud_import.show_id",
						"shows.id",
					]);
					return query;
				},
				innerJoin: (joined: string) => {
					if (joined === "show_djs") inherited = true;
					return query;
				},
				where: (_column: string, _operator: string, value: number) => {
					id = value;
					return query;
				},
				distinct: () => query,
				orderBy: () => query,
				limit: () => query,
				forUpdate: () => query,
				executeTakeFirstOrThrow: async () => {
					if (fail) throw new Error("private database details");
					return { id: 1 };
				},
				executeTakeFirst: async () => {
					if (fail) throw new Error("private database details");
					return id === 1 && !removed
						? {
								id: 1,
								title: "Dance",
								...(includesKey ? { mixcloud_key: null } : {}),
							}
						: undefined;
				},
				execute: async () => {
					if (fail) throw new Error("private database details");
					if (table === "dj_tags")
						return [
							{ id: 2, title: "B" },
							{ id: 1, title: "A" },
						];
					if (inherited)
						return [
							{ id: 2, title: "B" },
							{ id: 3, title: "C" },
						];
					return shows.map(({ id, title, mixcloud_key }) => ({
						id,
						title,
						mixcloud_key,
					}));
				},
			};
			return query;
		},
		deleteFrom: (table: string) => {
			expect(table).toBe("tags");
			let id = 0;
			const query = {
				where: (column: string, operator: string, value: number) => {
					expect([column, operator]).toEqual(["id", "="]);
					id = value;
					return query;
				},
				returning: () => query,
				executeTakeFirst: async () => {
					if (fail) throw new Error("private database details");
					if (id !== 1 || removed) return undefined;
					removed = true;
					return { id };
				},
			};
			return query;
		},
	} as never;
	const app = Fastify();
	await app.register(
		adminRoutes(
			{
				options: { secret },
				api: {
					getSession: async () =>
						role === null ? null : { user: { id: "user", role } },
				},
			} as never,
			database,
			{ username: "", password: "" },
			integration,
		),
	);
	return { app, isRemoved: () => removed };
};
const preview = (
	app: Awaited<ReturnType<typeof setup>>["app"],
	id: string = "1",
) => app.inject({ method: "GET", url: `/api/admin/tags/${id}/delete-impact` });
const remove = (
	app: Awaited<ReturnType<typeof setup>>["app"],
	payload: unknown = { id: 1 },
) =>
	app.inject({
		method: "POST",
		url: "/api/admin/remove-tag",
		payload: payload as object,
	});

describe("Tag deletion API", () => {
	test("returns 409 with safe failures, signed retry state, and no-store", async () => {
		const { app, isRemoved } = await setup("editor", false, [
			{
				id: 4,
				title: "Linked",
				mixcloud_key: "/odr/show/",
				mixcloud_url: null,
			},
		]);
		try {
			const response = await remove(app);
			expect(response.statusCode).toBe(409);
			expect(response.headers["cache-control"]).toBe("no-store");
			const body = response.json();
			expect(body.failures).toEqual([
				{
					showId: 4,
					title: "Linked",
					url: "https://www.mixcloud.com/odr/show/",
					reason: "unavailable",
				},
			]);
			expect(
				readTagDeletionRetry({ token: body.retryToken, secret }),
			).toMatchObject({
				userId: "user",
				tag: { id: 1, title: "Dance" },
				confirmed: [],
			});
			expect(isRemoved()).toBe(false);
			expect(
				(await remove(app, { id: 1, retryToken: body.retryToken })).statusCode,
			).toBe(409);
		} finally {
			await app.close();
		}
	});
	test("rejects retries with wrong owner, identity, tag ID, expiry or signature", async () => {
		const { app, isRemoved } = await setup();
		try {
			for (const state of [
				{ userId: "other", tag: { id: 1, title: "Dance" }, confirmed: [] },
				{ userId: "user", tag: { id: 2, title: "Dance" }, confirmed: [] },
				{ userId: "user", tag: { id: 1, title: "Changed" }, confirmed: [] },
				{
					userId: "user",
					tag: { id: 1, title: "Dance", mixcloud_key: "/genres/changed/" },
					confirmed: [],
				},
			]) {
				const retryToken = signTagDeletionRetry({ state, secret });
				expect((await remove(app, { id: 1, retryToken })).statusCode).toBe(400);
			}
			const state = {
				userId: "user",
				tag: { id: 1, title: "Dance" },
				confirmed: [],
			};
			const now = Date.now;
			let expired: string;
			try {
				Date.now = () => now() - 16 * 60_000;
				expired = signTagDeletionRetry({ state, secret });
			} finally {
				Date.now = now;
			}
			expect(
				(await remove(app, { id: 1, retryToken: expired })).statusCode,
			).toBe(400);
			expect(
				(await remove(app, { id: 1, retryToken: "tampered" })).statusCode,
			).toBe(400);
			expect(isRemoved()).toBe(false);
		} finally {
			await app.close();
		}
	});
	test("rejects conflicting and malformed retry/Delete anyway options", async () => {
		const { app, isRemoved } = await setup();
		try {
			for (const payload of [
				{ id: 1, action: "other" },
				{ id: 1, retryToken: "" },
				{ id: 1, retryToken: 42 },
				{ id: 1, action: "delete_anyway", retryToken: "token" },
			]) {
				expect((await remove(app, payload)).statusCode).toBe(400);
			}
			expect(isRemoved()).toBe(false);
		} finally {
			await app.close();
		}
	});
	test("Delete anyway skips credential loading and remote requests", async () => {
		const getAccessToken = mock(async () => {
			throw new Error("must not load credentials");
		});
		const { app, isRemoved } = await setup("editor", false, [], {
			store: { getAccessToken },
			client: {},
		} as unknown as MixcloudIntegration);
		try {
			const response = await remove(app, { id: 1, action: "delete_anyway" });
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual({ id: 1 });
			expect(response.headers["cache-control"]).toBe("no-store");
			expect(getAccessToken).not.toHaveBeenCalled();
			expect(isRemoved()).toBe(true);
		} finally {
			await app.close();
		}
	});
	test("loads acting editor credentials and reports storage failure safely", async () => {
		const getAccessToken = mock(async () => {
			throw new Error("private credential details");
		});
		const { app } = await setup(
			"editor",
			false,
			[
				{
					id: 4,
					title: "Linked",
					mixcloud_key: "/odr/show/",
					mixcloud_url: null,
				},
			],
			{
				store: { getAccessToken },
				client: {},
			} as unknown as MixcloudIntegration,
		);
		try {
			const response = await remove(app);
			expect(response.statusCode).toBe(409);
			expect(getAccessToken).toHaveBeenCalledWith("user");
			expect(response.body).not.toContain("private credential details");
		} finally {
			await app.close();
		}
	});
	test.each([
		{
			name: "linked import",
			key: "/odr/show/",
			url: "https://mixcloud.com/odr/show/",
		},
		{ name: "unlinked Show", key: null, url: null },
		{
			name: "Show with a URL but no import row",
			key: null,
			url: "https://mixcloud.com/odr/show/",
		},
	])("preview identifies $name", async ({ key, url }) => {
		const { app, isRemoved } = await setup("admin", false, [
			{ id: 4, title: "Z", mixcloud_key: key, mixcloud_url: url },
		]);
		try {
			const response = await preview(app);
			expect(response.statusCode).toBe(200);
			expect(response.json().shows).toEqual([
				{ id: 4, title: "Z", ...(key === null ? {} : { mixcloud_key: key }) },
			]);
			expect(isRemoved()).toBe(false);
		} finally {
			await app.close();
		}
	});
	test("preview rejects multiple cloudcasts linked to the same Show", async () => {
		const { app, isRemoved } = await setup("admin", false, [
			{ id: 4, title: "Z", mixcloud_key: "/odr/one/", mixcloud_url: null },
			{ id: 4, title: "Z", mixcloud_key: "/odr/two/", mixcloud_url: null },
		]);
		try {
			expect((await preview(app)).statusCode).toBe(500);
			expect(isRemoved()).toBe(false);
		} finally {
			await app.close();
		}
	});
	test("preview deduplicates direct/inherited DJs and sorts title ties by ID", async () => {
		const { app, isRemoved } = await setup();
		try {
			const response = await preview(app);
			expect(response.statusCode).toBe(200);
			expect(response.json()).toEqual({
				tag: { id: 1, title: "Dance" },
				shows: [
					{ id: 4, title: "Z" },
					{ id: 5, title: "Z" },
				],
				djs: [
					{ id: 1, title: "A", assignment: "direct" },
					{ id: 2, title: "B", assignment: "both" },
					{ id: 3, title: "C", assignment: "inherited" },
				],
			});
			expect(isRemoved()).toBe(false);
		} finally {
			await app.close();
		}
	});
	test("deletes once and returns 404 for repeated or unknown targets", async () => {
		const { app } = await setup();
		try {
			expect((await remove(app)).json()).toEqual({ id: 1 });
			expect((await remove(app)).statusCode).toBe(404);
			for (const id of [99, Number.MAX_SAFE_INTEGER]) {
				expect((await remove(app, { id })).statusCode).toBe(404);
				expect((await preview(app, String(id))).statusCode).toBe(404);
			}
		} finally {
			await app.close();
		}
	});
	test("invalid IDs and bodies are rejected without deletion", async () => {
		const { app, isRemoved } = await setup();
		try {
			for (const payload of [
				{},
				{ id: "1" },
				{ id: null },
				{ id: 0 },
				{ id: -1 },
				{ id: 1.5 },
				{ id: Number.MAX_SAFE_INTEGER + 1 },
			])
				expect((await remove(app, payload)).statusCode).toBe(400);
			for (const id of ["no", "0", "-1", "1.5", "1e0", "9007199254740992"])
				expect((await preview(app, id)).statusCode).toBe(400);
			expect(isRemoved()).toBe(false);
		} finally {
			await app.close();
		}
	});
	for (const [role, status] of [
		[null, 401],
		["user", 403],
	] as const)
		test(`requires admin access (${status})`, async () => {
			const { app, isRemoved } = await setup(role);
			try {
				expect((await preview(app)).statusCode).toBe(status);
				expect((await remove(app)).statusCode).toBe(status);
				expect(isRemoved()).toBe(false);
			} finally {
				await app.close();
			}
		});
	test("database failures return generic errors without deletion", async () => {
		const { app, isRemoved } = await setup("admin", true);
		try {
			for (const response of [await preview(app), await remove(app)]) {
				expect(response.statusCode).toBe(500);
				expect(response.json()).toEqual({ error: "Internal Server Error" });
			}
			expect(isRemoved()).toBe(false);
		} finally {
			await app.close();
		}
	});
});

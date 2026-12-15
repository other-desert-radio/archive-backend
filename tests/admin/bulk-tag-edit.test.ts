import { afterEach, describe, expect, test } from "bun:test";
import Fastify from "fastify";
import { adminRoutes } from "../../src/admin/admin.js";
import { createBulkTagEdits } from "../../src/admin/routes/tags/bulk-tag-edit.js";
import { tagColorSettings } from "../fixtures/tag-color-settings.js";

const originalTags = [
	{
		id: 1,
		title: "HOUSE",
		color: "#123456",
		reviewed: false,
		createdAt: new Date("2026-01-01"),
		mixcloud_key: "/genres/house/",
		mixcloud_url: "https://mixcloud.com/genres/house/",
	},
	{
		id: 2,
		title: "Ambient",
		color: "#abcdef",
		reviewed: true,
		createdAt: new Date("2026-01-02"),
		mixcloud_key: null,
		mixcloud_url: null,
	},
];
const redRules = {
	...tagColorSettings,
	hue_ranges: [[0, 0]] as [number, number][],
	saturation_min: 100,
	saturation_max: 100,
	lightness_min: 50,
	lightness_max: 50,
	preferred_lightness: 50,
	brightness_min: 100,
	brightness_max: 100,
};
const apps: ReturnType<typeof Fastify>[] = [];
afterEach(async () => {
	for (const app of apps.splice(0)) await app.close();
});

const setup = async (
	options: {
		role?: string | null;
		fail?: boolean;
		reviewed?: boolean;
		missingSettings?: boolean;
		mustChangePassword?: boolean;
		empty?: boolean;
	} = {},
) => {
	const tags = options.empty
		? []
		: structuredClone(originalTags).map((tag) => ({
				...tag,
				reviewed: options.reviewed ?? tag.reviewed,
			}));
	let reads = 0;
	const logs: string[] = [];
	const database = {
		selectFrom: (table: string) => {
			const query = {
				selectAll: () => query,
				select: () => query,
				where: () => query,
				orderBy: () => query,
				executeTakeFirst: async () => {
					reads++;
					if (options.fail) throw new Error("private database details");
					return options.missingSettings
						? undefined
						: structuredClone(tagColorSettings);
				},
				execute: async () => {
					reads++;
					if (options.fail) throw new Error("private database details");
					if (table !== "tags") throw new Error("Unexpected table");
					return tags.map((tag) => ({
						...tag,
						lowercase_title: tag.title.toLowerCase(),
					}));
				},
			};
			return query;
		},
		transaction: () => {
			const transaction = {
				setIsolationLevel: () => transaction,
				setAccessMode: () => transaction,
				execute: async (callback: (db: typeof database) => Promise<unknown>) =>
					callback(database),
			};
			return transaction;
		},
	};
	const app = Fastify({
		logger: { stream: { write: (line: string) => logs.push(line) } },
	});
	apps.push(app);
	await app.register(
		adminRoutes(
			{
				api: {
					getSession: async () =>
						options.role === null
							? null
							: {
									user: {
										id: "user-1",
										role: options.role ?? "admin",
										mustChangePassword: options.mustChangePassword ?? false,
									},
								},
				},
			} as never,
			database as never,
		),
	);
	return { app, tags, logs, database, reads: () => reads };
};
const preview = (
	app: ReturnType<typeof Fastify>,
	payload: object = { exclude_reviewed: true, text_transform: "lowercase" },
) =>
	app.inject({
		method: "POST",
		url: "/api/admin/tags/bulk-edit/preview",
		payload,
	});

describe("bulk tag settings and preview", () => {
	test("loads saved rules with an ISO timestamp and no-store caching", async () => {
		const { app } = await setup();
		const response = await app.inject("/api/admin/tags/color-settings");
		expect(response.statusCode).toBe(200);
		expect(response.headers["cache-control"]).toBe("private, no-store");
		expect(response.json()).toEqual({
			...tagColorSettings,
			updated_at: tagColorSettings.updated_at.toISOString(),
		});
	});
	test("previews lowercase, preserves metadata/review status, excludes reviewed, and never returns before", async () => {
		const { app, tags, logs } = await setup();
		const response = await preview(app);
		expect(response.statusCode).toBe(200);
		const body = response.json();
		expect(body.preview_id).toMatch(/^[0-9a-f-]{36}$/);
		expect(Date.parse(body.expires_at) - Date.now()).toBeGreaterThan(
			14 * 60_000,
		);
		expect(body.counts).toEqual({
			total: 2,
			eligible: 1,
			excluded: 1,
			changed: 1,
		});
		expect(body.saves_color_rules).toBe(false);
		expect(body.tags).toEqual([
			{
				after: {
					id: 1,
					title: "house",
					color: "#123456",
					reviewed: false,
					mixcloud_key: "/genres/house/",
					mixcloud_url: "https://mixcloud.com/genres/house/",
				},
				excluded: false,
			},
			{
				after: { id: 2, title: "Ambient", color: "#abcdef", reviewed: true },
				excluded: true,
			},
		]);
		expect(tags).toEqual(originalTags);
		expect(response.headers["cache-control"]).toBe("private, no-store");
		expect(logs.join("\n")).toContain(
			"[Bulk Tag Preview] preparation completed",
		);
		expect(logs.join("\n")).not.toContain("HOUSE");
		expect(
			body.tags.every((tag: object) => !Object.hasOwn(tag, "before")),
		).toBe(true);
	});
	test("editors can recolor all tags independently of lowercasing", async () => {
		const { app, tags } = await setup({ role: "editor" });
		const response = await preview(app, {
			exclude_reviewed: false,
			text_transform: "none",
			color_rules: redRules,
		});
		expect(response.statusCode).toBe(200);
		expect(response.json().counts).toEqual({
			total: 2,
			eligible: 2,
			excluded: 0,
			changed: 2,
		});
		expect(response.json().saves_color_rules).toBe(true);
		expect(
			response.json().tags.map((row: { after: object }) => row.after),
		).toMatchObject([
			{ title: "HOUSE", color: "#ff0000", reviewed: false },
			{ title: "Ambient", color: "#ff0000", reviewed: true },
		]);
		expect(tags).toEqual(originalTags);
	});
	test("supports both transformations and settings-only previews when every tag is excluded", async () => {
		const { app } = await setup({ reviewed: true });
		const excluded = await preview(app, {
			exclude_reviewed: true,
			text_transform: "lowercase",
			color_rules: redRules,
		});
		expect(excluded.statusCode).toBe(200);
		expect(excluded.json().counts).toEqual({
			total: 2,
			eligible: 0,
			excluded: 2,
			changed: 0,
		});
		expect(excluded.json().saves_color_rules).toBe(true);
		const included = await preview(app, {
			exclude_reviewed: false,
			text_transform: "lowercase",
			color_rules: redRules,
		});
		expect(
			included.json().tags.map((row: { after: object }) => row.after),
		).toMatchObject([
			{ title: "house", color: "#ff0000", reviewed: true },
			{ title: "ambient", color: "#ff0000", reviewed: true },
		]);
	});
	test("previews an empty collection", async () => {
		const { app } = await setup({ empty: true });
		const response = await preview(app, {
			exclude_reviewed: true,
			text_transform: "none",
			color_rules: redRules,
		});
		expect(response.statusCode).toBe(200);
		expect(response.json().counts).toEqual({
			total: 0,
			eligible: 0,
			excluded: 0,
			changed: 0,
		});
		expect(response.json().tags).toEqual([]);
	});
	test("rejects invalid/no-op requests and impossible rules before reading the database", async () => {
		const { app, reads } = await setup();
		for (const payload of [
			{},
			[],
			{ exclude_reviewed: "true", text_transform: "lowercase" },
			{ exclude_reviewed: true },
			{ exclude_reviewed: true, text_transform: "uppercase" },
			{ exclude_reviewed: true, text_transform: "none" },
			{ exclude_reviewed: true, text_transform: "lowercase", reviewed: true },
			{
				exclude_reviewed: true,
				text_transform: "lowercase",
				requestedBy: "someone-else",
			},
			{
				exclude_reviewed: true,
				text_transform: "lowercase",
				color_rules: null,
			},
			{ exclude_reviewed: true, text_transform: "lowercase", color_rules: {} },
			...[
				{ ...redRules, hue_ranges: [] },
				{ ...redRules, saturation_min: 101 },
				{ ...redRules, saturation_max: 99 },
				{ ...redRules, lightness_min: 51 },
				{ ...redRules, brightness_min: 0, brightness_max: 0 },
			].map((color_rules) => ({
				exclude_reviewed: true,
				text_transform: "none",
				color_rules,
			})),
		])
			expect((await preview(app, payload)).statusCode).toBe(400);
		expect(reads()).toBe(0);
	});
	test("protects both routes before database access, including password-change and origin guards", async () => {
		for (const options of [
			{ role: null },
			{ role: "user" },
			{ mustChangePassword: true },
		]) {
			const { app, reads } = await setup(options);
			const status = options.role === null ? 401 : 403;
			expect(
				(await app.inject("/api/admin/tags/color-settings")).statusCode,
			).toBe(status);
			expect((await preview(app)).statusCode).toBe(status);
			expect(reads()).toBe(0);
		}
		const { app, reads } = await setup();
		for (const headers of [
			{ origin: "https://untrusted.test" },
			{ cookie: "session=test" },
		]) {
			expect(
				(
					await app.inject({
						method: "POST",
						url: "/api/admin/tags/bulk-edit/preview",
						headers,
						payload: { exclude_reviewed: true, text_transform: "lowercase" },
					})
				).statusCode,
			).toBe(403);
		}
		expect(reads()).toBe(0);
	});
	test("returns generic failures for missing settings and database errors", async () => {
		for (const options of [{ fail: true }, { missingSettings: true }]) {
			const { app } = await setup(options);
			for (const response of [
				await app.inject("/api/admin/tags/color-settings"),
				await preview(app),
			]) {
				expect(response.statusCode).toBe(500);
				expect(response.body).not.toContain("private database details");
				expect(response.body).not.toContain("migration");
			}
		}
	});
	test("apply validates its request, rejects unknown previews, and enforces authentication", async () => {
		const { app, reads } = await setup();
		for (const payload of [
			{},
			{ preview_id: "bad" },
			{ preview_id: crypto.randomUUID(), title: "injected" },
		]) {
			expect(
				(
					await app.inject({
						method: "POST",
						url: "/api/admin/tags/bulk-edit/apply",
						payload,
					})
				).statusCode,
			).toBe(400);
		}
		expect(
			(
				await app.inject({
					method: "POST",
					url: "/api/admin/tags/bulk-edit/apply",
					payload: { preview_id: crypto.randomUUID() },
				})
			).statusCode,
		).toBe(409);
		expect(reads()).toBe(0);
		const signedOut = await setup({ role: null });
		expect(
			(
				await signedOut.app.inject({
					method: "POST",
					url: "/api/admin/tags/bulk-edit/apply",
					payload: { preview_id: crypto.randomUUID() },
				})
			).statusCode,
		).toBe(401);
	});
	test("closing preview storage prevents new preparations", async () => {
		const { database, reads } = await setup();
		const service = createBulkTagEdits(database as never);
		service.close();
		await expect(
			service.prepare("owner", {
				exclude_reviewed: true,
				text_transform: "lowercase",
			}),
		).rejects.toThrow("closed");
		expect(reads()).toBe(0);
	});
});

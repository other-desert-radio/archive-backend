import { expect, test } from "bun:test";
import {
	loadTagDeleteImpact,
	readTagDeletionResponse,
	removeTag,
} from "../../src/admin-ui/loaders/remove-tag.js";

test("loads impact using the tag ID and posts only the deletion contract", async () => {
	const impact = { tag: { id: 7, title: "Ambient" }, shows: [], djs: [] };
	expect(
		await loadTagDeleteImpact(7, async (url, options) => {
			expect(url).toBe("/api/admin/tags/7/delete-impact");
			expect(options).toBeUndefined();
			return Response.json(impact);
		}),
	).toEqual(impact);
	expect(
		await removeTag({ id: 7 }, async (url, options) => {
			expect(url).toBe("/api/admin/remove-tag");
			expect(options?.method).toBe("POST");
			expect(options?.headers).toEqual({ "content-type": "application/json" });
			expect(JSON.parse(options?.body as string)).toEqual({ id: 7 });
			return Response.json({ id: 7 });
		}),
	).toEqual({ status: "deleted", id: 7 });
});

test("preview and deletion failures retain useful server and HTTP details", async () => {
	await expect(
		loadTagDeleteImpact(7, async () =>
			Response.json({ error: "Not Found" }, { status: 404 }),
		),
	).rejects.toThrow("Not Found");
	await expect(
		removeTag(
			{ id: 7 },
			async () => new Response("Bad gateway", { status: 502 }),
		),
	).rejects.toThrow("HTTP 502");
});

const partial = {
	error: "Some updates failed",
	retryToken: "signed-token",
	failures: [
		{
			showId: 1,
			title: "Failed Show",
			url: "https://www.mixcloud.com/odr/show/",
			reason: "failed",
		},
	],
};
test("returns typed partial details and preserves the signed retry token", async () => {
	const before = Date.now();
	const result = await readTagDeletionResponse(
		Response.json(partial, { status: 409 }),
	);
	expect(result).toMatchObject({ status: "needs_attention", ...partial });
	if (result.status !== "needs_attention")
		throw new Error("expected partial result");
	expect(result.retryAt).toBeGreaterThanOrEqual(before);
	expect(result.retryAt).toBeLessThanOrEqual(Date.now());
});
test.each([undefined, "invalid", "999999999999999999999999"])(
	"missing or invalid rate limit uses 60 seconds: %s",
	async (retryAfter) => {
		const start = Date.now();
		const result = await readTagDeletionResponse(
			Response.json(
				{
					...partial,
					failures: [
						{
							...partial.failures[0],
							reason: "rate_limited",
							...(retryAfter === undefined ? {} : { retryAfter }),
						},
					],
				},
				{ status: 409 },
			),
		);
		if (result.status !== "needs_attention")
			throw new Error("expected partial result");
		expect(result.retryAt).toBeGreaterThanOrEqual(start + 60_000);
		expect(result.retryAt).toBeLessThanOrEqual(Date.now() + 60_000);
	},
);
test("uses the longest provider rate-limit delay", async () => {
	const start = Date.now();
	const result = await readTagDeletionResponse(
		Response.json(
			{
				...partial,
				failures: [
					{ ...partial.failures[0], reason: "rate_limited", retryAfter: "2" },
					{
						...partial.failures[0],
						showId: 2,
						reason: "rate_limited",
						retryAfter: "10",
					},
				],
			},
			{ status: 409 },
		),
	);
	if (result.status !== "needs_attention")
		throw new Error("expected partial result");
	expect(result.retryAt).toBeGreaterThanOrEqual(start + 10_000);
	expect(result.retryAt).toBeLessThanOrEqual(Date.now() + 10_000);
});
test.each([
	{},
	{ ...partial, retryToken: "" },
	{ ...partial, failures: [{ ...partial.failures[0], reason: "unknown" }] },
	{
		...partial,
		failures: [{ ...partial.failures[0], url: "javascript:alert(1)" }],
	},
	{ ...partial, failures: [{ ...partial.failures[0], showId: -1 }] },
])("rejects malformed partial results: %j", async (body) => {
	await expect(
		readTagDeletionResponse(Response.json(body, { status: 409 })),
	).rejects.toThrow("invalid response (HTTP 409)");
});
test("rejects malformed success and non-JSON partial responses", async () => {
	await expect(readTagDeletionResponse(Response.json({}))).rejects.toThrow(
		"invalid response",
	);
	await expect(
		readTagDeletionResponse(new Response("bad JSON", { status: 409 })),
	).rejects.toThrow("HTTP 409");
});
test("sends retry and Delete anyway payloads unchanged", async () => {
	for (const payload of [
		{ id: 7, retryToken: "signed-token" },
		{ id: 7, action: "delete_anyway" as const },
	]) {
		const result = await removeTag(payload, async (_url, options) => {
			expect(JSON.parse(String(options?.body))).toEqual(payload);
			return Response.json({ id: 7 });
		});
		expect(result).toEqual({ status: "deleted", id: 7 });
	}
});

import { describe, expect, test } from "bun:test";
import {
	modifyTag,
	readTagRenameResponse,
} from "../../src/admin-ui/loaders/modify-tag.js";

const payload = {
	edit_type: "full_edit" as const,
	id: 1,
	title: "Ambient",
	color: "#123456",
	mixcloud_key: "",
	mixcloud_url: "",
};
describe("modifyTag loader", () => {
	test("sends only the keyed review request", async () => {
		const review = { edit_type: "review" as const, id: 1, reviewed: false };
		const saved = {
			id: 1,
			title: "Ambient",
			color: "#123456",
			reviewed: false,
		};
		expect(
			await modifyTag(review, async (_input, init) => {
				expect(JSON.parse(init?.body as string)).toEqual(review);
				return new Response(JSON.stringify(saved));
			}),
		).toEqual({ status: "saved", tag: saved });
	});
	test("posts the shared replacement contract and returns the saved Tag", async () => {
		const saved = {
			id: 1,
			title: payload.title,
			color: payload.color,
			reviewed: true,
		};
		expect(
			await modifyTag(payload, async (input, init) => {
				expect(input).toBe("/api/admin/modify-tag");
				expect(init?.method).toBe("POST");
				expect(init?.headers).toEqual({ "content-type": "application/json" });
				expect(JSON.parse(init?.body as string)).toEqual(payload);
				return new Response(JSON.stringify(saved));
			}),
		).toEqual({ status: "saved", tag: saved });
	});
	test("includes actionable server failures and HTTP status", async () => {
		await expect(
			modifyTag(
				payload,
				async () =>
					new Response(
						'{"error":"Another tag already uses this title. Choose a different title."}',
						{ status: 400 },
					),
			),
		).rejects.toThrow("Choose a different title.");
		await expect(
			modifyTag(
				payload,
				async () => new Response("Bad gateway", { status: 502 }),
			),
		).rejects.toThrow("HTTP 502");
	});
	test("posts retry and Rename anyway controls and returns partial details without throwing", async () => {
		for (const controls of [
			{ retryToken: "signed-token" },
			{ action: "rename_anyway" as const },
		]) {
			const request = { ...payload, ...controls };
			const result = await modifyTag(request, async (_url, options) => {
				expect(JSON.parse(String(options?.body))).toEqual(request);
				return Response.json(partial, { status: 409 });
			});
			expect(result).toMatchObject({ status: "needs_attention", ...partial });
		}
	});
});

const savedTag = { id: 1, title: "Dubwise", color: "#123456", reviewed: true };
const failure = {
	showId: 7,
	title: "Show",
	url: "https://www.mixcloud.com/odr/show/",
	reason: "failed",
};
const partial = {
	error: "Some updates need attention",
	failures: [failure],
	retryToken: "signed-token",
};

describe("readTagRenameResponse", () => {
	test("returns a validated saved tag and preserves optional remote metadata", async () => {
		for (const tag of [
			savedTag,
			{
				...savedTag,
				mixcloud_key: "/genres/dubwise/",
				mixcloud_url: "https://www.mixcloud.com/genres/dubwise/",
			},
		]) {
			expect(await readTagRenameResponse(Response.json(tag))).toEqual({
				status: "saved",
				tag,
			});
		}
	});
	test("keeps failed URLs and signed state available without a rate-limit delay", async () => {
		const start = Date.now();
		const result = await readTagRenameResponse(
			Response.json(partial, { status: 409 }),
		);
		expect(result).toMatchObject({ status: "needs_attention", ...partial });
		if (result.status !== "needs_attention")
			throw new Error("Expected partial result");
		expect(result.retryAt).toBeGreaterThanOrEqual(start);
		expect(result.retryAt).toBeLessThanOrEqual(Date.now());
	});
	test.each([undefined, "invalid", "-1", "1.5", "999999999999999999999999"])(
		"defaults invalid or missing rate-limit delays to 60 seconds: %s",
		async (retryAfter) => {
			const start = Date.now();
			const result = await readTagRenameResponse(
				Response.json(
					{
						...partial,
						failures: [
							{
								...failure,
								reason: "rate_limited",
								...(retryAfter === undefined ? {} : { retryAfter }),
							},
						],
					},
					{ status: 409 },
				),
			);
			if (result.status !== "needs_attention")
				throw new Error("Expected partial result");
			expect(result.retryAt).toBeGreaterThanOrEqual(start + 60_000);
			expect(result.retryAt).toBeLessThanOrEqual(Date.now() + 60_000);
		},
	);
	test("uses the longest rate-limit delay and ignores delays on other failures", async () => {
		const start = Date.now();
		const result = await readTagRenameResponse(
			Response.json(
				{
					...partial,
					failures: [
						{ ...failure, reason: "rate_limited", retryAfter: "2" },
						{ ...failure, showId: 8, reason: "rate_limited", retryAfter: "10" },
						{ ...failure, showId: 9, retryAfter: "900" },
					],
				},
				{ status: 409 },
			),
		);
		if (result.status !== "needs_attention")
			throw new Error("Expected partial result");
		expect(result.retryAt).toBeGreaterThanOrEqual(start + 10_000);
		expect(result.retryAt).toBeLessThanOrEqual(Date.now() + 10_000);
	});
	test.each([
		{},
		{ ...savedTag, id: -1 },
		{ ...savedTag, title: null },
		{ ...savedTag, color: 42 },
		{ ...savedTag, reviewed: "true" },
		{ ...savedTag, mixcloud_key: null },
	])("rejects malformed saved tags: %j", async (body) => {
		await expect(readTagRenameResponse(Response.json(body))).rejects.toThrow(
			"invalid response (HTTP 200)",
		);
	});
	test.each([
		{},
		{ ...partial, retryToken: "" },
		{ ...partial, failures: [{ ...failure, reason: "unknown" }] },
		{ ...partial, failures: [{ ...failure, url: "javascript:alert(1)" }] },
		{ ...partial, failures: [{ ...failure, showId: 0 }] },
		{ ...partial, failures: [{ ...failure, retryAfter: 60 }] },
	])("rejects malformed partial responses: %j", async (body) => {
		await expect(
			readTagRenameResponse(Response.json(body, { status: 409 })),
		).rejects.toThrow("invalid response (HTTP 409)");
	});
	test("rejects non-JSON success/partial bodies and preserves actionable HTTP errors", async () => {
		for (const status of [200, 409]) {
			await expect(
				readTagRenameResponse(new Response("bad JSON", { status })),
			).rejects.toThrow(`HTTP ${status}`);
		}
		await expect(
			readTagRenameResponse(
				Response.json(
					{ error: "The tag changed. Reload it before retrying." },
					{ status: 400 },
				),
			),
		).rejects.toThrow("The tag changed.");
		await expect(
			readTagRenameResponse(new Response("Bad gateway", { status: 502 })),
		).rejects.toThrow("HTTP 502");
	});
});

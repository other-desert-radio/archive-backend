import { expect, test } from "bun:test";
import { createMixcloudClient } from "../../src/mixcloud/index.js";

const config = {
	clientId: "client",
	clientSecret: "secret",
	redirectUri: "https://example.test/callback",
	tokenEncryptionKey: Buffer.alloc(32),
};
const key = "/odr/show/";
const token = "private-token";

test("sends only supplied metadata as multipart form fields", async () => {
	const client = createMixcloudClient(config, {
		fetcher: async (url, options) => {
			expect(url.href).toBe("https://api.mixcloud.com/upload/odr/show/edit/");
			expect(options).toMatchObject({
				method: "POST",
				redirect: "error",
				headers: { Authorization: "Bearer private-token" },
			});
			expect(options.signal).toBeInstanceOf(AbortSignal);
			if (!(options.body instanceof FormData))
				throw new Error("Expected multipart");
			expect([...options.body]).toEqual([
				["name", "New title"],
				["tags-0-tag", "House"],
				["sections-0-chapter", "Intro"],
				["sections-0-start_time", "0"],
				["sections-1-artist", "Artist"],
				["sections-1-song", "Song"],
				["sections-1-start_time", "12"],
			]);
			return Response.json({ result: { success: true, key } });
		},
	});
	expect(
		await client.editCloudcast(token, key, {
			title: "New title",
			tags: ["House"],
			tracklist: [
				{ chapter: "Intro", start_time: 0 },
				{ artist: "Artist", song: "Song", start_time: 12 },
			],
		}),
	).toMatchObject({ success: true, key, providerStatus: 200 });
});

test("rejects invalid edits and explicit clears before sending a request", async () => {
	const client = createMixcloudClient(config, {
		fetcher: async () => {
			throw new Error("Unexpected request");
		},
	});
	for (const edit of [{}, { tags: Array(6).fill("House") }]) {
		expect(await client.editCloudcast(token, key, edit)).toEqual({
			success: false,
			reason: "invalid_input",
		});
	}
	expect(
		await client.editCloudcast(token, "//other.test/show/", { title: "Title" }),
	).toEqual({
		success: false,
		reason: "invalid_input",
	});
	expect(await client.editCloudcast(token, key, { tracklist: [] })).toEqual({
		success: false,
		reason: "unsupported_clear",
	});
});

test("classifies provider failures without returning response bodies", async () => {
	const cases = [
		[
			Response.json({ error: token }, { status: 401 }),
			"authorization_denied",
			undefined,
		],
		[new Response(null, { status: 403 }), "authorization_denied", undefined],
		[new Response(null, { status: 404 }), "missing_show", undefined],
		[
			new Response(null, { status: 403, headers: { "Retry-After": "12" } }),
			"rate_limited",
			"12",
		],
		[
			Response.json({ error: { retry_after: 7 } }, { status: 429 }),
			"rate_limited",
			"7",
		],
		[
			Response.json({ result: { success: true, key: "/odr/wrong/" } }),
			"unexpected_response",
			undefined,
		],
		[new Response("not JSON"), "unexpected_response", undefined],
	] as const;
	for (const [response, reason, retryAfter] of cases) {
		const client = createMixcloudClient(config, {
			fetcher: async () => response,
		});
		expect(
			await client.editCloudcast(token, key, { description: "Notes" }),
		).toMatchObject({
			success: false,
			reason,
			providerStatus: response.status,
			...(retryAfter === undefined ? {} : { retryAfter }),
		});
	}
});

test("distinguishes timeouts from other transport failures", async () => {
	for (const [name, reason] of [
		["TimeoutError", "timeout"],
		["TypeError", "unexpected_response"],
	]) {
		const client = createMixcloudClient(config, {
			fetcher: async () => {
				throw new DOMException(token, name);
			},
		});
		expect(await client.editCloudcast(token, key, { title: "Title" })).toEqual({
			success: false,
			reason,
		});
	}
});

test("describes an unexpected response without retaining provider values", async () => {
	const client = createMixcloudClient(config, {
		fetcher: async () =>
			Response.json({
				success: true,
				result: { key: token },
				access_token: token,
			}),
	});
	const result = await client.editCloudcast(token, key, { title: "Title" });
	expect(result).toEqual({
		success: false,
		reason: "unexpected_response",
		providerStatus: 200,
		response: {
			contentType: "application/json",
			validJson: true,
			hasResult: true,
			topLevelSuccess: true,
			hasResultKey: true,
			resultKeyMatches: false,
			hasError: false,
		},
	});
	expect(JSON.stringify(result)).not.toContain(token);
});

test("sends an explicit empty description to clear it", async () => {
	const client = createMixcloudClient(config, {
		fetcher: async (_url, { body }) => {
			if (!(body instanceof FormData)) {
				throw new Error("Expected multipart");
			}
			expect([...body]).toEqual([["description", ""]]);
			return Response.json({ result: { success: true, key } });
		},
	});
	expect(
		await client.editCloudcast(token, key, { description: "" }),
	).toMatchObject({ success: true, key });
});

test("sends a candidate empty tag field when removing the last tag", async () => {
	const client = createMixcloudClient(config, {
		fetcher: async (_url, { body }) => {
			if (!(body instanceof FormData)) {
				throw new Error("Expected multipart");
			}
			expect([...body]).toEqual([["tags-0-tag", ""]]);
			return Response.json({ result: { success: true, key } });
		},
	});
	expect(await client.editCloudcast(token, key, { tags: [] })).toMatchObject({
		success: true,
		key,
	});
});

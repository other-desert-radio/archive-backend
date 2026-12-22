import { expect, spyOn, test } from "bun:test";
import Fastify from "fastify";
import { fetchMixcloud } from "../../src/admin/routes/mixcloud-imports/fetch-mixcloud.js";
import {
	createLoggedMixcloudFetch,
	createMixcloudClient,
} from "../../src/mixcloud/index.js";

const capture = () => {
	const entries: Record<string, unknown>[] = [];
	const logger = Fastify({
		logger: {
			stream: { write: (line: string) => entries.push(JSON.parse(line)) },
		},
	}).log;
	return { entries, logger };
};

test("multipart logs contain text and file metadata, redact auth and echoes, preserve transport", async () => {
	const { entries, logger } = capture();
	const body = new FormData();
	body.set("name", "Desert frequencies");
	body.set("tags-0-tag", "Ambient");
	body.set("sections-0-start_time", "0");
	body.set("mp3", new File(["audio-data"], "show.mp3", { type: "audio/mpeg" }));
	const response = Response.json({
		result: { success: true },
		echo: "private-token",
		responseOnly: "provider-payload-omitted",
		nested: { access_token: "other-secret" },
	});
	const fetcher = createLoggedMixcloudFetch(
		async (url, options) => {
			expect(url.toString()).toBe("https://upload-api.mixcloud.com/");
			expect(options.body).toBe(body);
			expect(new Headers(options.headers).get("authorization")).toBe(
				"Bearer private-token",
			);
			return response;
		},
		() => logger,
	);
	const result = await fetcher(new URL("https://upload-api.mixcloud.com/"), {
		method: "POST",
		headers: { Authorization: "Bearer private-token" },
		body,
	});
	expect(result).toBe(response);
	expect(await result.json()).toHaveProperty("echo", "private-token");
	expect(entries[0]?.body).toEqual({
		name: "Desert frequencies",
		"tags-0-tag": "Ambient",
		"sections-0-start_time": "0",
		mp3: { filename: "show.mp3", contentType: "audio/mpeg", bytes: 10 },
	});
	expect(entries[1]?.requestId).toBe(entries[0]?.requestId);
	expect(entries[1]?.status).toBe(200);
	const logs = JSON.stringify(entries);
	for (const secret of [
		"private-token",
		"other-secret",
		"audio-data",
		"provider-payload-omitted",
	])
		expect(logs).not.toContain(secret);
	expect(logs).toContain("REDACTED");
});

test("OAuth client logs prepared authorization and exchange without credential values", async () => {
	const { entries, logger } = capture();
	const client = createMixcloudClient(
		{
			clientId: "private-client",
			clientSecret: "private-secret",
			redirectUri: "https://example.com/api/admin/mixcloud/callback",
			tokenEncryptionKey: "unused",
		},
		{
			logger: () => logger,
			fetcher: async () => new Response("access_token=private-result"),
		},
	);
	client.authorizationUrl("private-state");
	expect(
		await client.exchangeCode(
			new URLSearchParams({ state: "private-state", code: "private-code" }),
			"private-state",
		),
	).toBe("private-result");
	expect(entries.map((entry) => entry.event)).toEqual([
		"mixcloud.authorization_prepared",
		"mixcloud.request",
		"mixcloud.response",
	]);
	const logs = JSON.stringify(entries);
	for (const secret of [
		"private-client",
		"private-secret",
		"private-state",
		"private-code",
		"private-result",
	])
		expect(logs).not.toContain(secret);
});

test("network failures log a safe cause and preserve the thrown error", async () => {
	const { entries, logger } = capture();
	const failure = new Error("token-bearing URL must not appear");
	const fetcher = createLoggedMixcloudFetch(
		async () => {
			throw failure;
		},
		() => logger,
	);
	await expect(
		fetcher(new URL("https://api.mixcloud.com/me/"), {}),
	).rejects.toBe(failure);
	expect(entries[1]?.failure).toBe("network_error");
	expect(JSON.stringify(entries)).not.toContain(failure.message);
});

test("response summaries preserve status without cloning or reading the body", async () => {
	const { entries, logger } = capture();
	const response = new Response(
		new ReadableStream({
			start(controller) {
				controller.error(new Error("private-error"));
			},
		}),
		{ status: 429 },
	);
	const clone = spyOn(response, "clone");
	try {
		const fetcher = createLoggedMixcloudFetch(
			async () => response,
			() => logger,
		);
		const result = await fetcher(
			new URL("https://upload-api.mixcloud.com/"),
			{},
		);
		expect(result).toBe(response);
		expect(result.bodyUsed).toBe(false);
		expect(clone).not.toHaveBeenCalled();
		expect(entries[1]).toEqual(
			expect.objectContaining({
				event: "mixcloud.response",
				status: 429,
				requestId: entries[0]?.requestId,
				elapsedMs: expect.any(Number),
			}),
		);
		expect(entries[1]).not.toHaveProperty("body");
		expect(entries[1]).not.toHaveProperty("headers");
		expect(JSON.stringify(entries)).not.toContain("private-error");
	} finally {
		clone.mockRestore();
	}
});

test("upload client logs disk-backed media metadata and edit fields without local paths", async () => {
	const { entries, logger } = capture();
	const client = createMixcloudClient(
		{
			clientId: "client-id",
			clientSecret: "secret-value",
			redirectUri: "https://example.com/callback",
			tokenEncryptionKey: "unused",
		},
		{
			logger: () => logger,
			fetcher: async () =>
				Response.json({ result: { success: true, key: "/odr/show/" } }),
		},
	);
	const path = new URL("../admin/fixtures/silence.mp3", import.meta.url)
		.pathname;
	expect(
		(
			await client.upload("private-token", {
				title: "Show",
				tags: ["Ambient"],
				path,
			})
		).success,
	).toBe(true);
	expect(entries[0]?.body).toMatchObject({
		name: "Show",
		"tags-0-tag": "Ambient",
		mp3: { filename: "show.mp3", contentType: "audio/mpeg", bytes: 957 },
	});
	expect(
		(
			await client.editCloudcast("private-token", "/odr/show/", {
				title: "Updated",
				tags: [],
			})
		).success,
	).toBe(true);
	expect(entries[2]?.url).toBe(
		"https://api.mixcloud.com/upload/odr/show/edit/",
	);
	expect(entries[2]?.body).toEqual({ name: "Updated", "tags-0-tag": "" });
	expect(JSON.stringify(entries)).not.toContain(path);
});

test("pagination logs every query and redacts credentials in legacy progress logs", async () => {
	const { entries, logger } = capture();
	let calls = 0;
	await fetchMixcloud(
		(async () =>
			Response.json(
				++calls === 1
					? {
							data: [],
							paging: {
								next: "https://api.mixcloud.com/odr/cloudcasts/?limit=100&offset=100&access_token=private-page-token",
							},
						}
					: { data: [] },
			)) as typeof fetch,
		logger,
		{ MIXCLOUD_URL: "https://www.mixcloud.com/odr/" },
	);
	const requests = entries.filter(
		(entry) => entry.event === "mixcloud.request",
	);
	expect(requests).toHaveLength(2);
	expect(requests[1]?.query).toMatchObject({
		limit: "100",
		offset: "100",
		access_token: "[REDACTED — present]",
	});
	expect(JSON.stringify(entries)).not.toContain("private-page-token");
});

test("timeouts produce a correlated safe failure event", async () => {
	const { entries, logger } = capture();
	const fetcher = createLoggedMixcloudFetch(
		async () => {
			throw new DOMException("private-timeout-detail", "TimeoutError");
		},
		() => logger,
	);
	await expect(
		fetcher(new URL("https://api.mixcloud.com/me/"), {}),
	).rejects.toThrow();
	expect(entries[1]?.failure).toBe("timeout");
	expect(entries[1]?.requestId).toBe(entries[0]?.requestId);
	expect(JSON.stringify(entries)).not.toContain("private-timeout-detail");
});

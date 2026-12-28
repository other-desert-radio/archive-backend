import { expect, mock, spyOn, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import sharp from "sharp";
import type { MixcloudIntegration } from "../../src/admin/routes/mixcloud/index.js";
import { uploadMixcloudHandler } from "../../src/admin/routes/mixcloud/routes/upload/upload-mixcloud.js";
import type { TypedDatabase } from "../../src/admin/routes/types.js";
// Fixtures are short silent recordings generated with ffmpeg, with no external media.
import { auth } from "../../src/auth/auth.js";

const selectDJs = mock(async () => [{ id: 1 }]);
const selectSpecial = mock(async () => ({ id: 7 }));
const insertPending = mock(async () => ({ id: 42 }));
const values = mock((_input: unknown) => ({
	returningAll: () => ({ executeTakeFirstOrThrow: insertPending }),
}));
const database = {
	transaction: () => ({
		execute: (run: (transaction: unknown) => unknown) => run(database),
	}),
	selectFrom: () => ({
		select: () => ({
			where: () => ({
				execute: selectDJs,
				executeTakeFirst: selectSpecial,
				forKeyShare: () => ({ executeTakeFirst: selectSpecial }),
			}),
		}),
	}),
	insertInto: () => ({ values }),
} as unknown as TypedDatabase;

const integration: MixcloudIntegration = {
	client: {
		upload: async () => ({ success: true, statusCode: 200, key: "/odr/show/" }),
	} as MixcloudIntegration["client"],
	store: {
		getAccessToken: async () => "test-token",
	} as MixcloudIntegration["store"],
};

const audio = new Uint8Array(
	await Bun.file(
		new URL("./fixtures/silence.mp3", import.meta.url),
	).arrayBuffer(),
);
const temporaryUploads = async () =>
	(await readdir(tmpdir()))
		.filter((name) => name.startsWith("archive-mixcloud-upload-"))
		.sort();

const send = async (
	changes: Record<string, string | undefined> = {},
	bytes = audio,
	filename = "show.mp3",
	extra?: string,
	image?: File,
	imageFirst = false,
	logs?: string[],
	expectedFailure: Record<string, unknown> = { success: false },
) => {
	const app = Fastify({
		logger: logs ? { stream: { write: (line) => logs.push(line) } } : false,
	});
	await app.register(multipart, { limits: { fileSize: 1 } });
	const session = spyOn(auth.api, "getSession").mockResolvedValue({
		user: { id: "acting-user", role: "editor", mustChangePassword: false },
	} as never);
	app.post("/upload", uploadMixcloudHandler(auth, integration, database));
	const form = new FormData();
	for (const [name, value] of Object.entries({
		title: "Show",
		mixcloud_title: "DJ - Show",
		date: "2024-02-29",
		tags: '["House"]',
		djs: "[1]",
		...changes,
	}))
		if (value !== undefined) form.set(name, value);
	if (imageFirst && image) form.set("image", image);
	form.set("mp3", new File([bytes], filename));
	if (!imageFirst && image) form.set("image", image);
	if (extra) form.append(extra, "duplicate");
	const request = new Request("http://localhost/upload", {
		method: "POST",
		body: form,
	});
	const before = await temporaryUploads();
	try {
		const response = await app.inject({
			method: "POST",
			url: "/upload",
			headers: { "content-type": request.headers.get("content-type") ?? "" },
			payload: Buffer.from(await request.arrayBuffer()),
		});
		if (response.statusCode === 200)
			expect(response.json()).toEqual({
				success: true,
				uploadId: 42,
				key: "/odr/show/",
				url: "https://www.mixcloud.com/odr/show/",
			});
		else if (response.json().uploaded)
			expect(response.json()).toEqual({
				success: false,
				uploaded: true,
				key: "/odr/show/",
				url: "https://www.mixcloud.com/odr/show/",
			});
		else expect(response.json()).toEqual(expectedFailure);
		expect(await temporaryUploads()).toEqual(before);
		return response.statusCode;
	} finally {
		session.mockRestore();
		await app.close();
	}
};

test("streams valid audio despite the smaller global file limit, then cleans up", async () => {
	expect(await send()).toBe(200);
});

test("rejects an ID3 metadata header without audio", async () => {
	expect(
		await send({}, new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 0])),
	).toBe(400);
});

test("rejects malformed metadata and cleans up audio", async () => {
	for (const changes of [
		{ title: " " },
		{ mixcloud_title: " " },
		{ mixcloud_title: undefined },
		{ title: undefined },
		{ date: "2025-02-29" },
		{ date: "invalid" },
		{ tags: "{}" },
		{ tags: "not json" },
		{ tags: '[" "]' },
		{ tags: '["a","b","c","d","e","f"]' },
	])
		expect(await send(changes)).toBe(400);
});

test("rejects empty, renamed, or unsupported audio", async () => {
	expect(await send({}, new Uint8Array())).toBe(400);
	expect(await send({}, new Uint8Array([1, 2, 3, 4]))).toBe(400);
	expect(await send({}, audio, "show.wav")).toBe(400);
});

test("rejects duplicate and unexpected fields", async () => {
	// Duplicate and unknown fields are rejected after draining the request.
	expect(await send({}, audio, "show.mp3", "title")).toBe(400);
	expect(await send({ unexpected: "x" })).toBe(400);
});

test("rejects requests without multipart", async () => {
	const app = Fastify();
	await app.register(multipart);
	const session = spyOn(auth.api, "getSession").mockResolvedValue({
		user: { id: "acting-user", role: "editor", mustChangePassword: false },
	} as never);
	app.post("/upload", uploadMixcloudHandler(auth, integration, database));
	try {
		const result = await app.inject({
			method: "POST",
			url: "/upload",
			payload: {},
		});
		expect(result.statusCode).toBe(400);
	} finally {
		session.mockRestore();
		await app.close();
	}
});

test("rejects WAV audio renamed to MP3", async () => {
	const wav = new Uint8Array(
		await Bun.file(
			new URL("./fixtures/silence.wav", import.meta.url),
		).arrayBuffer(),
	);
	expect(await send({}, wav)).toBe(400);
});

for (const configured of [false, true]) {
	test(`rejects ${configured ? "disconnected" : "unconfigured"} upload before reading audio`, async () => {
		const app = Fastify();
		const session = spyOn(auth.api, "getSession").mockResolvedValue({
			user: { id: "acting-user", role: "editor", mustChangePassword: false },
		} as never);
		const token = spyOn(integration.store, "getAccessToken").mockResolvedValue(
			undefined,
		);
		app.post(
			"/upload",
			uploadMixcloudHandler(
				auth,
				configured ? integration : undefined,
				database,
			),
		);
		try {
			const result = await app.inject({
				method: "POST",
				url: "/upload",
				payload: {},
			});
			expect(result.statusCode).toBe(configured ? 403 : 503);
			expect(result.json()).toEqual({ success: false });
		} finally {
			token.mockRestore();
			session.mockRestore();
			await app.close();
		}
	});
}

test("uses the acting user's token and never uploads invalid audio", async () => {
	const token = spyOn(integration.store, "getAccessToken").mockResolvedValue(
		"acting-token",
	);
	const provider = spyOn(integration.client, "upload").mockResolvedValue({
		success: true,
		statusCode: 200,
		key: "/odr/show/",
	});
	try {
		expect(await send()).toBe(200);
		expect(token).toHaveBeenCalledWith("acting-user");
		expect(provider.mock.calls[0]?.[0]).toBe("acting-token");
		expect(provider.mock.calls[0]?.[1].title).toBe("DJ - Show");
		provider.mockClear();
		expect(await send({}, new Uint8Array([0, 1, 2]))).toBe(400);
		expect(provider).not.toHaveBeenCalled();
	} finally {
		token.mockRestore();
		provider.mockRestore();
	}
});

test("preserves provider rejection and cleans up the temporary file", async () => {
	const provider = spyOn(integration.client, "upload").mockResolvedValue({
		success: false,
		statusCode: 502,
	});
	try {
		expect(
			await send(
				{},
				audio,
				"show.mp3",
				undefined,
				undefined,
				false,
				undefined,
				{ success: false, source: "mixcloud" },
			),
		).toBe(502);
	} finally {
		provider.mockRestore();
	}
});

const coverBytes = await sharp({
	create: { width: 1200, height: 1200, channels: 3, background: "red" },
})
	.webp()
	.toBuffer();
const cover = new File([coverBytes], "cover.webp", { type: "image/webp" });

test("passes validated WebP unchanged to the client and cleans up both files", async () => {
	const paths: string[] = [];
	const provider = spyOn(integration.client, "upload").mockImplementation(
		async (_token, upload) => {
			expect(upload.imagePath).toBeDefined();
			if (!upload.imagePath) throw new Error("Expected image path");
			expect(await readFile(upload.imagePath)).toEqual(coverBytes);
			paths.push(upload.path, upload.imagePath);
			return { success: true, statusCode: 200, key: "/odr/show/" };
		},
	);
	try {
		for (const first of [false, true])
			expect(await send({}, audio, "show.mp3", undefined, cover, first)).toBe(
				200,
			);
		for (const path of paths) expect(await Bun.file(path).exists()).toBe(false);
	} finally {
		provider.mockRestore();
	}
});

test("rejects invalid artwork without calling the provider", async () => {
	const nonSquare = await sharp({
		create: { width: 1200, height: 600, channels: 3, background: "red" },
	})
		.webp()
		.toBuffer();
	const png = await sharp(coverBytes).png().toBuffer();
	const provider = spyOn(integration.client, "upload");
	try {
		for (const image of [
			new File([], "empty.webp", { type: "image/webp" }),
			new File(["invalid"], "bad.webp", { type: "image/webp" }),
			new File([coverBytes.subarray(0, 100)], "truncated.webp", {
				type: "image/webp",
			}),
			new File([nonSquare], "wide.webp", { type: "image/webp" }),
			new File([png], "disguised.webp", { type: "image/webp" }),
			new File([coverBytes], "cover.png", { type: "image/webp" }),
			new File([coverBytes], "cover.webp", { type: "image/png" }),
		])
			expect(await send({}, audio, "show.mp3", undefined, image)).toBe(400);
		expect(await send({}, audio, "show.mp3", "image", cover)).toBe(400);
		expect(provider).not.toHaveBeenCalled();
	} finally {
		provider.mockRestore();
	}
});

test("enforces image byte limit while streaming and cleans up", async () => {
	const provider = spyOn(integration.client, "upload");
	try {
		const image = new File([new Uint8Array(10_000_001)], "huge.webp", {
			type: "image/webp",
		});
		const logs: string[] = [];
		expect(
			await send({}, audio, "show.mp3", undefined, image, false, logs),
		).toBe(413);
		const output = logs.join("");
		expect(output).toContain("upload starting");
		expect(output).toContain("MP3 received");
		expect(output).toContain("artwork exceeds 10000000 bytes");
		expect(output).toContain("archive rejected the request -- HTTP 413");
		expect(output).not.toContain("test-token");
		expect(provider).not.toHaveBeenCalled();
	} finally {
		provider.mockRestore();
	}
});

test("cleans up artwork on provider failure", async () => {
	const provider = spyOn(integration.client, "upload").mockResolvedValue({
		success: false,
		statusCode: 502,
		providerStatus: 413,
		responseBody: "Request Entity Too Large",
	});
	try {
		const logs: string[] = [];
		expect(
			await send({}, audio, "show.mp3", undefined, cover, false, logs, {
				success: false,
				source: "mixcloud",
				providerStatus: 413,
				responseBody: "Request Entity Too Large",
			}),
		).toBe(502);
		const output = logs.join("");
		expect(output).toContain("WebP artwork validated");
		expect(output).toContain("Mixcloud responded -- HTTP 413");
		expect(output).toContain("Request Entity Too Large");
		expect(output).not.toContain("archive rejected the request");
	} finally {
		provider.mockRestore();
	}
});

test("forwards optional description verbatim and rejects oversized descriptions", async () => {
	const provider = spyOn(integration.client, "upload").mockResolvedValue({
		success: true,
		statusCode: 200,
		key: "/odr/show/",
	});
	try {
		for (const description of [
			"",
			"Line one\nLine two",
			"x".repeat(1000),
			"a\n".repeat(500),
		]) {
			expect(await send({ description })).toBe(200);
			expect(provider.mock.calls.at(-1)?.[1].description).toBe(description);
		}
		provider.mockClear();
		expect(await send({ description: "x".repeat(1001) })).toBe(400);
		expect(provider).not.toHaveBeenCalled();
		expect(
			await send({ description: "test" }, audio, "show.mp3", "description"),
		).toBe(400);
	} finally {
		provider.mockRestore();
	}
});

test("retains editorial fields and selected DJs in the pending record", async () => {
	values.mockClear();
	expect(
		await send({
			title: "  Archive title  ",
			description: "Our description",
			djs: "[1,1]",
		}),
	).toBe(200);
	expect(values).toHaveBeenCalledWith({
		tracklist: "[]",
		title: "Archive title",
		mixcloud_title: "DJ - Show",
		description: "Our description",
		date: new Date("2024-02-29T00:00:00.000Z"),
		djs: [1],
		tags: ["House"],
		created_by: "acting-user",
		mixcloud_key: "/odr/show/",
		mixcloud_data: null,
		show_id: null,
		special_id: null,
	});
});
test("rejects invalid or missing DJs without uploading", async () => {
	const provider = spyOn(integration.client, "upload");
	try {
		for (const djs of [undefined, "[]", "[0]", "[1.5]", '["1"]', "not-json"])
			expect(await send({ djs })).toBe(400);
		selectDJs.mockResolvedValueOnce([]);
		expect(await send()).toBe(400);
		expect(provider).not.toHaveBeenCalled();
	} finally {
		provider.mockRestore();
	}
});
test("distinguishes a pending-record failure after successful provider upload", async () => {
	insertPending.mockRejectedValueOnce(
		Object.assign(new Error("database offline test-token"), { code: "08006" }),
	);
	const provider = spyOn(integration.client, "upload");
	try {
		const logs: string[] = [];
		expect(
			await send({}, audio, "show.mp3", undefined, cover, false, logs, {
				success: false,
				source: "mixcloud",
				providerStatus: 413,
				responseBody: "Request Entity Too Large",
			}),
		).toBe(500);
		const output = logs.join("");
		expect(output).toContain('"errorCode":"08006"');
		expect(output).toContain('"stage":"record_pending"');
		expect(output).toContain('"limitBytes":4000000000');
		expect(output).not.toContain("test-token");
		expect(provider).toHaveBeenCalledTimes(1);
	} finally {
		provider.mockRestore();
	}
});
test("does not write pending records when the provider rejects the upload", async () => {
	values.mockClear();
	const provider = spyOn(integration.client, "upload").mockResolvedValue({
		success: false,
		statusCode: 502,
	});
	try {
		expect(
			await send(
				{},
				audio,
				"show.mp3",
				undefined,
				undefined,
				false,
				undefined,
				{ success: false, source: "mixcloud" },
			),
		).toBe(502);
		expect(values).not.toHaveBeenCalled();
	} finally {
		provider.mockRestore();
	}
});

test("uploads with a special alone or with DJs retain it in pending storage", async () => {
	for (const djs of ["[]", "[1]"]) {
		expect(await send({ djs, special_id: "7" })).toBe(200);
		expect(values.mock.calls.at(-1)?.[0]).toMatchObject({
			special_id: 7,
			djs: JSON.parse(djs),
		});
	}
});
test("invalid or missing specials reject before calling the provider", async () => {
	for (const special_id of ["0", "-1", "1.5", "abc", "", "2147483648", "1e0"])
		expect(await send({ special_id })).toBe(400);
	selectSpecial.mockResolvedValueOnce(undefined as never);
	const upload = spyOn(integration.client, "upload");
	try {
		expect(await send({ djs: "[]", special_id: "7" })).toBe(400);
		expect(upload).not.toHaveBeenCalled();
	} finally {
		upload.mockRestore();
	}
});

test("retains the pending draft when its Special is deleted during provider upload", async () => {
	const upload = spyOn(integration.client, "upload").mockImplementationOnce(
		async () => {
			selectSpecial.mockResolvedValueOnce(undefined as never);
			return { success: true, statusCode: 200, key: "/odr/show/" };
		},
	);
	try {
		expect(
			await send({
				djs: "[]",
				special_id: "7",
				title: "Special show",
				description: "Retained draft",
			}),
		).toBe(200);
		expect(values.mock.calls.at(-1)?.[0]).toMatchObject({
			special_id: null,
			djs: [],
			title: "Special show",
			description: "Retained draft",
			date: new Date("2024-02-29T00:00:00.000Z"),
			mixcloud_title: "DJ - Show",
			tags: ["House"],
			mixcloud_key: "/odr/show/",
			show_id: null,
		});
		expect(upload).toHaveBeenCalledTimes(1);
	} finally {
		upload.mockRestore();
	}
});

test("validates and retains upload tracklists", async () => {
	const tracklist = [
		{ artist: " Artist ", song: " Song ", start_time: 0 },
		{ chapter: "End", start_time: null },
	];
	const upload = spyOn(integration.client, "upload").mockResolvedValue({
		success: true,
		statusCode: 200,
		key: "/odr/show/",
	});
	try {
		expect(await send({ tracklist: JSON.stringify(tracklist) })).toBe(200);
		const normalized = [
			{ artist: "Artist", song: "Song", start_time: 0 },
			tracklist[1],
		];
		expect(upload.mock.calls.at(-1)?.[1].tracklist).toEqual(normalized);
		expect(values.mock.calls.at(-1)?.[0]).toMatchObject({
			tracklist: JSON.stringify(normalized),
		});
		for (const invalid of [
			"{",
			"null",
			"{}",
			'[{"artist":"A","song":"S","start_time":-1}]',
			'[{"chapter":" ","start_time":0}]',
		]) {
			upload.mockClear();
			expect(await send({ tracklist: invalid })).toBe(400);
			expect(upload).not.toHaveBeenCalled();
		}
	} finally {
		upload.mockRestore();
	}
});

for (const failure of [
	{
		statusCode: 403,
		providerStatus: 403,
		responseBody: '{"error":"Forbidden"}',
	},
	{ statusCode: 502, providerStatus: 500, responseBody: "Provider failed" },
	{ statusCode: 504, failureStage: "request" },
] as const) {
	test(`forwards provider diagnostics ${JSON.stringify(failure)}`, async () => {
		const provider = spyOn(integration.client, "upload").mockResolvedValue({
			success: false,
			...failure,
		});
		try {
			const { statusCode, ...diagnostics } = failure;
			expect(
				await send(
					{},
					audio,
					"show.mp3",
					undefined,
					undefined,
					false,
					undefined,
					{
						success: false,
						source: "mixcloud",
						...diagnostics,
					},
				),
			).toBe(statusCode);
		} finally {
			provider.mockRestore();
		}
	});
}

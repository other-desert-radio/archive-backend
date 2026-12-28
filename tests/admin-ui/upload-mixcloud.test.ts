import { expect, spyOn, test } from "bun:test";
import { uploadMixcloud } from "../../src/admin-ui/loaders/upload-mixcloud.js";

for (const status of [400, 413, 502]) {
	test(`upload loader sends metadata/audio and preserves failure for HTTP ${status}`, async () => {
		const fetcher = spyOn(globalThis, "fetch").mockImplementation(
			async (input, init) => {
				expect(input).toBe("/api/admin/mixcloud/upload");
				expect(init?.method).toBe("POST");
				const body = init?.body;
				expect(body).toBeInstanceOf(FormData);
				if (!(body instanceof FormData)) throw new Error("Expected multipart");
				expect(body.get("title")).toBe("Test");
				expect(body.get("mixcloud_title")).toBe("DJ - Test");
				expect(body.get("date")).toBe("2026-10-26");
				expect(body.get("djs")).toBe("[1]");
				expect(body.get("tags")).toBe('["House"]');
				expect(body.get("mp3")).toBeInstanceOf(File);
				expect(body.has("image")).toBe(false);
				return Response.json({ success: false }, { status });
			},
		);
		try {
			await expect(
				uploadMixcloud({
					title: "Test",
					mixcloud_title: "DJ - Test",
					date: "2026-10-26",
					djs: [1],
					tags: ["House"],
					mp3: new File(["audio"], "show.mp3"),
				}),
			).rejects.toThrow(
				status === 502
					? "archive upload endpoint returned HTTP 502"
					: status === 413
						? "exceeds"
						: "Upload failed",
			);
		} finally {
			fetcher.mockRestore();
		}
	});
}

test("upload loader includes cropped WebP bytes and metadata", async () => {
	const image = new File(["cropped-webp"], "cover.webp", {
		type: "image/webp",
	});
	const fetcher = spyOn(globalThis, "fetch").mockImplementation(
		async (_input, init) => {
			const body = init?.body;
			if (!(body instanceof FormData)) throw new Error("Expected multipart");
			const received = body.get("image");
			if (!(received instanceof File)) throw new Error("Expected image");
			expect(received.name).toBe("cover.webp");
			expect(received.type).toBe("image/webp");
			expect(await received.text()).toBe("cropped-webp");
			expect(body.get("description")).toBe("Line one\nLine two");
			return Response.json({
				success: true,
				uploadId: 42,
				key: "/odr/show/",
				url: "https://www.mixcloud.com/odr/show/",
			});
		},
	);
	try {
		const result = await uploadMixcloud({
			title: "Show",
			mixcloud_title: "DJ - Show",
			date: "2026-10-26",
			djs: [1],
			tags: [],
			mp3: new File(["audio"], "show.mp3"),
			image,
			description: "Line one\nLine two",
		});
		expect(result.uploadId).toBe(42);
	} finally {
		fetcher.mockRestore();
	}
});

test("reports a confirmed provider upload when pending storage fails", async () => {
	const fetcher = spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json(
			{
				success: false,
				uploaded: true,
				key: "/odr/show/",
				url: "https://www.mixcloud.com/odr/show/",
			},
			{ status: 500 },
		),
	);
	try {
		await expect(
			uploadMixcloud({
				title: "Show",
				mixcloud_title: "DJ - Show",
				date: "2026-10-26",
				djs: [1],
				tags: [],
				mp3: new File(["audio"], "show.mp3"),
			}),
		).rejects.toThrow("Do not upload again");
	} finally {
		fetcher.mockRestore();
	}
});

for (const [status, body] of [
	[403, '{"error":"Forbidden"}'],
	[413, "Too large"],
	[429, "Slow down"],
	[500, "<html>Failed</html>"],
	[200, '{"error":"Rejected"}'],
] as const) {
	test(`displays provider HTTP ${status} and its body`, async () => {
		await expectFailure(
			Response.json(
				{
					success: false,
					source: "mixcloud",
					providerStatus: status,
					responseBody: body,
				},
				{ status: status === 200 ? 502 : status },
			),
			status >= 400 && status < 500
				? `Mixcloud rejected the upload (HTTP ${status}) — ${body}`
				: `Mixcloud upload returned HTTP ${status} — ${body}`,
		);
	});
}
async function expectFailure(response: Response, message: string) {
	const fetcher = spyOn(globalThis, "fetch").mockResolvedValue(response);
	try {
		await expect(
			uploadMixcloud({
				title: "Show",
				mixcloud_title: "Show",
				date: "2026-10-26",
				djs: [],
				tags: [],
				mp3: new File(["audio"], "show.mp3"),
			}),
		).rejects.toThrow(message);
	} finally {
		fetcher.mockRestore();
	}
}
test("handles missing provider diagnostics and gateway bodies", async () => {
	await expectFailure(
		Response.json(
			{
				success: false,
				source: "mixcloud",
				providerStatus: 500,
				responseBody: "",
			},
			{ status: 502 },
		),
		"response body was empty",
	);
	await expectFailure(
		Response.json(
			{
				success: false,
				source: "mixcloud",
				providerStatus: 500,
				failureStage: "response_body",
			},
			{ status: 502 },
		),
		"response body could not be read",
	);
	await expectFailure(
		Response.json(
			{ success: false, source: "mixcloud", failureStage: "request" },
			{ status: 504 },
		),
		"upload outcome is unknown",
	);
	await expectFailure(
		new Response("<html>Gateway timeout</html>", { status: 504 }),
		"archive upload endpoint returned HTTP 504",
	);
	await expectFailure(
		Response.json({ success: false }, { status: 403 }),
		"Reconnect Mixcloud",
	);
});

test("unconfirmed uploads retain duplicate prevention guidance", async () => {
	const warning =
		"The upload outcome is unknown. Check Mixcloud before retrying to avoid a duplicate upload.";
	for (const response of [
		Response.json(
			{
				success: false,
				source: "mixcloud",
				providerStatus: 200,
				failureStage: "response_body",
			},
			{ status: 502 },
		),
		Response.json(
			{
				success: false,
				source: "mixcloud",
				providerStatus: 200,
				responseBody: '{"unexpected":true}',
			},
			{ status: 502 },
		),
		Response.json(
			{
				success: false,
				source: "mixcloud",
				providerStatus: 200,
				responseBody: "",
			},
			{ status: 502 },
		),
		Response.json({ success: true }),
		new Response("Gateway error", { status: 502 }),
		new Response("Gateway timeout", { status: 504 }),
	]) {
		await expectFailure(response, warning);
	}
});

import { expect, test } from "bun:test";
import {
	applyBulkTagEdit,
	loadTagColorSettings,
	previewBulkTagEdit,
} from "../../src/admin-ui/loaders/bulk-tag-edit.js";

test("bulk preview sends transformation rules; apply sends only the preview ID", async () => {
	const request = {
		exclude_reviewed: true,
		text_transform: "lowercase" as const,
	};
	const requests: { url: string; body: unknown }[] = [];
	const fetcher: typeof fetch = async (url, init) => {
		requests.push({
			url: String(url),
			body: init?.body ? JSON.parse(String(init.body)) : undefined,
		});
		return Response.json({ preview_id: "preview", tags: [] });
	};
	await loadTagColorSettings(fetcher);
	await previewBulkTagEdit(request, fetcher);
	await applyBulkTagEdit("preview", fetcher);
	expect(requests).toEqual([
		{ url: "/api/admin/tags/color-settings", body: undefined },
		{ url: "/api/admin/tags/bulk-edit/preview", body: request },
		{ url: "/api/admin/tags/bulk-edit/apply", body: { preview_id: "preview" } },
	]);
});
test("bulk loaders retain actionable server errors including stale previews", async () => {
	const failure: typeof fetch = async () =>
		Response.json(
			{ error: "Tags changed. Generate a new preview." },
			{ status: 409 },
		);
	await expect(applyBulkTagEdit("preview", failure)).rejects.toThrow(
		"Generate a new preview",
	);
	await expect(
		previewBulkTagEdit(
			{ exclude_reviewed: true, text_transform: "lowercase" },
			failure,
		),
	).rejects.toThrow("HTTP 409");
	await expect(loadTagColorSettings(failure)).rejects.toThrow("Tags changed");
});

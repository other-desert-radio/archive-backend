import { expect } from "@playwright/test";
import type { MixcloudImportAdminRow } from "../src/admin-ui/loaders/mixcloud-imports.js";
import { test } from "./auth-fixtures.js";
import { fixtureDJs, importRows } from "./fixtures/import-show-data.js";

const changed = (id: number): MixcloudImportAdminRow => ({
	...importRows[0],
	id,
	key: `/changed/${id}/`,
	show_id: 100 + id,
	imported_at: "2026-01-01T00:00:00.000Z",
	special_id: 7,
	data_changed: true,
	decoded_djs: ["Known DJ"],
	mixcloud_tags: [],
	derived_title: `Latest ${id}`,
	show_name: `Archive ${id}`,
	name: `Remote ${id}`,
	date_source: "title",
});

let rows: MixcloudImportAdminRow[];
let posts: {
	action: string;
	id: number;
	source: Record<string, unknown>;
	show?: Record<string, unknown>;
}[];
let failure: number;
let release: (() => void) | undefined;
let hold: boolean;
test.beforeEach(async ({ page }) => {
	rows = [changed(2), changed(1)];
	posts = [];
	failure = 0;
	hold = false;
	release = undefined;
	await page.route("**/api/admin/mixcloud-imports", (route) =>
		route.fulfill({ json: rows }),
	);
	await page.route("**/api/admin/mixcloud-import/status", (route) =>
		route.fulfill({
			json: {
				auto_parsed: 0,
				unparsable: 0,
				data_changed: rows.filter((row) => row.data_changed).length,
				missing_djs: [],
			},
		}),
	);
	await page.route("**/api/admin/djs", (route) =>
		route.fulfill({ json: fixtureDJs }),
	);
	await page.route("**/api/admin/tags", (route) => route.fulfill({ json: [] }));
	await page.route("**/api/admin/specials", (route) =>
		route.fulfill({ json: [{ id: 7, title: "Existing Special", tags: [] }] }),
	);
	await page.route("**/api/admin/validate-tags", (route) =>
		route.fulfill({ json: { valid: [], invalid: [] } }),
	);
	await page.route("**/api/admin/mixcloud-imports/review", async (route) => {
		const body = route.request().postDataJSON();
		posts.push(body);
		if (hold)
			await new Promise<void>((resolve) => {
				release = resolve;
			});
		if (failure)
			return route.fulfill({
				status: failure,
				json: {
					error:
						failure === 409
							? "Mixcloud source changed. Reload the page before trying again."
							: "Save unavailable",
				},
			});
		rows = rows.map((row) =>
			row.id === body.id ? { ...row, data_changed: false } : row,
		);
		return route.fulfill({
			json: {
				id: body.id,
				show: {
					id: 100 + body.id,
					title: body.show?.title ?? "Existing Show",
					date: "2026-10-01",
					createdAt: "2026-01-01Z",
					duration: 3661,
					url: "https://example.test/show",
					image: "https://example.test/large",
					mixcloud_image_small: "https://example.test/small",
					mixcloud_image_large: "https://example.test/large",
					special: { id: 7, title: "Existing Special" },
					djs: [1],
					tags: [],
					tracklist: [],
				},
			},
		});
	});
});

const openReview = async (page: import("@playwright/test").Page) => {
	await page.goto("/#mixcloud");
	const launcher = page.getByRole("button", { name: /^data changed/ });
	await expect(launcher.locator("span")).toHaveText("2");
	await expect(launcher.locator("span")).toHaveCSS(
		"background-color",
		"rgb(255, 223, 0)",
	);
	await expect(launcher.locator("span")).toHaveCSS("color", "rgb(0, 0, 0)");
	await launcher.click();
	await expect(
		page.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue("Archive 1");
	await expect(
		page.getByRole("button", { name: "Save changes", exact: true }),
	).toBeEnabled();
};

test("saving advances the queue, preserves Special, and clears counts", async ({
	page,
}) => {
	await openReview(page);
	await expect(page.getByRole("dialog")).toContainText("Existing Special");
	await expect(page.getByText("Don't import", { exact: true })).toHaveCount(0);
	await page
		.getByRole("textbox", { name: "title", exact: true })
		.fill("Reviewed title");
	await page.getByRole("button", { name: "Save changes", exact: true }).click();
	await expect(
		page.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue("Archive 2");
	expect(posts[0]).toMatchObject({
		action: "apply",
		id: 1,
		source: { show_id: 101, derived_title: "Latest 1" },
		show: { title: "Reviewed title", special_id: 7, djs: [1] },
	});
	await expect(
		page.getByRole("button", { name: "Keep existing Show", exact: true }),
	).toHaveCount(0);
	await expect(page.getByRole("dialog")).toContainText(
		"This show has been updated on mixcloud. Clicking save updates the show in ODR's archive",
	);
	await page.getByRole("button", { name: "Save changes", exact: true }).click();
	await expect(
		page.getByRole("dialog", { name: /^Review changed data/ }),
	).toHaveCount(0);
	expect(posts[1]).toMatchObject({
		action: "apply",
		id: 2,
		show: { title: "Archive 2" },
	});

	await expect(
		page.getByRole("button", { name: /^data changed/ }),
	).toBeDisabled();
});

test("skipping retains flags; dirty cancellation and navigation use discard protection", async ({
	page,
}) => {
	await openReview(page);
	await page.getByRole("button", { name: "Next Show", exact: true }).click();
	await expect(
		page.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue("Archive 2");
	await page
		.getByRole("button", { name: "Previous Show", exact: true })
		.click();
	await page
		.getByRole("textbox", { name: "title", exact: true })
		.fill("Unsaved");
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.getByRole("button", { name: "Keep editing", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Cancel", exact: true }),
	).toBeFocused();
	await page.getByRole("button", { name: "Next Show", exact: true }).click();
	await page
		.getByRole("button", { name: "Discard changes", exact: true })
		.click();
	await expect(
		page.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue("Archive 2");
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	expect(posts).toHaveLength(0);
	expect(rows.filter((row) => row.data_changed)).toHaveLength(2);
	await expect(
		page.getByRole("button", { name: /^data changed/ }),
	).toBeFocused();
});

test("failure retains draft and pending requests block dismissal and duplicate actions", async ({
	page,
}) => {
	await openReview(page);
	await page
		.getByRole("textbox", { name: "title", exact: true })
		.fill("Retry draft");
	failure = 409;
	await page.getByRole("button", { name: "Save changes", exact: true }).click();
	await expect(page.getByRole("alert")).toContainText(
		"Mixcloud source changed",
	);
	await expect(
		page.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue("Retry draft");
	expect(rows.every((row) => row.data_changed)).toBe(true);
	failure = 0;
	hold = true;
	await page.getByRole("button", { name: "Save changes", exact: true }).click();
	await expect(
		page.getByRole("button", { name: "Cancel", exact: true }),
	).toBeDisabled();
	await expect(
		page.getByRole("button", { name: "Next Show", exact: true }),
	).toBeDisabled();
	await page.keyboard.press("Escape");
	await expect(
		page.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue("Retry draft");
	await expect.poll(() => release !== undefined).toBe(true);
	release?.();
	await expect(
		page.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue("Archive 2");
	expect(posts).toHaveLength(2);
});

for (const width of [1440, 390, 320]) {
	test(`changed review fits and remains keyboard accessible at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await openReview(page);
		await page.evaluate(() => document.fonts.ready);
		await expect(
			page.getByRole("button", { name: "Save changes", exact: true }),
		).toBeVisible();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		const dialog = page.getByRole("dialog", { name: /^Review changed data/ });
		const bounds = await dialog.boundingBox();
		expect(bounds?.x).toBeGreaterThanOrEqual(0);
		expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
		await page.screenshot({
			path: `/tmp/mixcloud-changed-${width}.png`,
			fullPage: true,
		});
		await page.getByRole("button", { name: "Cancel", exact: true }).focus();
		await page.keyboard.press("Escape");
		await expect(
			page.getByRole("button", { name: /^data changed/ }),
		).toBeFocused();
	});
}

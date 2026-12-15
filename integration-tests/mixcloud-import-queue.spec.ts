import { expect } from "@playwright/test";
import type { MixcloudImportAdminRow } from "../src/admin-ui/loaders/mixcloud-imports.js";
import { test } from "./auth-fixtures.js";
import {
	fixtureDJs,
	fixtureTags,
	importRows,
	resolvedTags,
} from "./fixtures/import-show-data.js";

test.use({
	baseURL: process.env.E2E_BASE_URL ?? "http://api:3000",
});
const ready = (id: number): MixcloudImportAdminRow => ({
	...importRows[0],
	key: "/queue-source/",
	excluded_from_import: false,
	data_changed: false,
	djs: [],
	dj_names: [],
	tags: [],
	id,
	name: `Source ${id}`,
	derived_title: `Ready ${id}`,
	decoded_djs: ["Known DJ"],
	parser_version: 1,
	parser_key: "test",
	date_source: "title",
});
const review = (id: number): MixcloudImportAdminRow => ({
	...ready(id),
	derived_title: `Review ${id}`,
	date_source: "created_time",
});

type State = {
	rows: MixcloudImportAdminRow[];
	posts: number;
	failSave: boolean;
	failReload: boolean;
	alreadyImported: boolean;
	release?: () => void;
	hold: boolean;
	listReads: number;
	refreshPosts: number;
};
let state: State;
test.beforeEach(async ({ page }) => {
	state = {
		rows: [
			ready(9),
			review(4),
			ready(2),
			{ ...ready(1), show_id: 77, imported_at: "2026-10-01T00:00:00Z" },
			review(6),
		],
		posts: 0,
		failSave: false,
		failReload: false,
		alreadyImported: false,
		hold: false,
		listReads: 0,
		refreshPosts: 0,
	};
	await page.route("**/api/admin/mixcloud-imports", (route) => {
		state.listReads++;
		return route.fulfill(
			state.failReload ? { status: 500 } : { json: state.rows },
		);
	});
	await page.route("**/api/admin/mixcloud-import/status", (route) =>
		route.fulfill({
			json: {
				missing_djs: [],
				auto_parsed: state.rows.filter(
					(row) =>
						!row.excluded_from_import &&
						row.show_id === undefined &&
						row.date_source === "title",
				).length,
				data_changed: 0,
				unparsable: state.rows.filter(
					(row) =>
						!row.excluded_from_import &&
						row.show_id === undefined &&
						row.date_source !== "title",
				).length,
			},
		}),
	);
	await page.route("**/api/admin/djs", (route) =>
		route.fulfill({ json: fixtureDJs }),
	);
	await page.route("**/api/admin/create-tag", (route) =>
		route.fulfill({
			status: 201,
			json: {
				id: 101,
				color: "#aabbcc",
				reviewed: false,
				...route.request().postDataJSON(),
			},
		}),
	);
	await page.route("**/api/admin/tags", (route) =>
		route.fulfill({ json: fixtureTags }),
	);
	await page.route("**/api/admin/validate-tags", (route) =>
		route.fulfill({ json: resolvedTags }),
	);
	await page.route("**/api/admin/refresh-mixcloud", (route) => {
		state.refreshPosts++;
		return route.fulfill({ json: { status: "ok" } });
	});
	await page.route("**/api/admin/create-show", async (route) => {
		state.posts++;
		const payload = route.request().postDataJSON();
		if (state.hold)
			await new Promise<void>((resolve) => {
				state.release = resolve;
			});
		if (state.failSave)
			return route.fulfill({ status: 500, json: { error: "Failure" } });
		const show = {
			tracklist: [],
			id: 100 + payload.mixcloud_import_id,
			createdAt: "2026-10-01T00:00:00Z",
			...payload,
			date: `${payload.date}T00:00:00Z`,
			tags: [10],
			djs: payload.djs,
		};
		state.rows = state.rows.map((row) =>
			row.id === payload.mixcloud_import_id
				? {
						...row,
						show_id: show.id,
						imported_at: "2026-10-01T00:00:00Z",
						excluded_from_import: false,
						data_changed: false,
						show_name: show.title,
					}
				: row,
		);
		return route.fulfill({
			status: state.alreadyImported ? 200 : 201,
			json: show,
		});
	});
	await page.route("**/api/admin/mixcloud-import/exclusion", (route) => {
		if (state.failSave)
			return route.fulfill({ status: 500, json: { error: "Save failed" } });
		const { id } = route.request().postDataJSON();
		state.rows = state.rows.map((row) =>
			row.id === id ? { ...row, excluded_from_import: true } : row,
		);
		return route.fulfill({ json: { id, excluded_from_import: true } });
	});
	await page.goto("/#mixcloud");
	await expect(
		page.getByRole("button", { name: /^ready for import/ }),
	).toBeEnabled();
});

const sourceId = (page: import("@playwright/test").Page) =>
	page
		.locator("dl > div")
		.filter({ has: page.locator("dt", { hasText: /^name$/ }) })
		.locator("dd");
const launch = (
	page: import("@playwright/test").Page,
	category = "ready for import",
) => page.getByRole("button", { name: new RegExp(`^${category}`) }).click();
const save = (page: import("@playwright/test").Page) =>
	page.getByRole("button", { name: "Import", exact: true });

test("both launchers queue all pending category rows in ID order regardless of search/sort", async ({
	page,
}) => {
	await page.getByRole("textbox", { name: "Search Mixcloud" }).fill("Ready 9");
	await page.getByRole("button", { name: /^ID / }).click();
	await launch(page);
	await expect(sourceId(page)).toHaveText("Source 2");
	await expect(
		page.getByRole("button", { name: "Back to start", exact: true }),
	).toBeHidden();
	await page.getByRole("button", { name: "Next Show" }).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await page.getByRole("button", { name: "Close", exact: true }).click();
	await expect(
		page.getByRole("textbox", { name: "Search Mixcloud" }),
	).toHaveValue("Ready 9");
	await expect(page.locator("tbody tr")).toHaveCount(1);
	await launch(page, "needs review");
	await expect(sourceId(page)).toHaveText("Source 4");
	await page.getByRole("button", { name: "Next Show" }).click();
	await expect(sourceId(page)).toHaveText("Source 6");
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.getByRole("dialog")).toBeHidden();
	await expect(
		page.getByRole("button", { name: /^needs review/ }),
	).toBeFocused();
	expect(state.posts).toBe(0);
});

test("Cancel closes the session without advancing or importing", async ({
	page,
}) => {
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await expect(
		page.getByRole("button", { name: "Skip", exact: true }),
	).toHaveCount(0);
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.getByRole("dialog")).toBeHidden();
	await expect(
		page.getByRole("button", { name: /^ready for import/ }),
	).toBeFocused();
	await launch(page);
	await expect(sourceId(page)).toHaveText("Source 2");
	await expect(
		page.getByRole("button", { name: "Back to start", exact: true }),
	).toBeHidden();
	expect(state.posts).toBe(0);
});

test("Next preserves counts, category progress resumes independently after reload, and Cancel closes", async ({
	page,
}) => {
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await page.getByRole("button", { name: "Next Show", exact: true }).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await expect(
		page.getByRole("button", { name: "Back to start", exact: true }),
	).toBeVisible();
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.getByRole("dialog")).toBeHidden();
	await expect(
		page.getByRole("button", { name: /^ready for import/ }),
	).toBeFocused();
	await launch(page);
	await expect(sourceId(page)).toHaveText("Source 9");
	await expect(
		page.getByRole("heading", { name: "Import Show 2/2", exact: true }),
	).toBeVisible();
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.getByRole("button", { name: /^needs review/ }).click();
	await expect(sourceId(page)).toHaveText("Source 4");
	await expect(
		page.getByRole("heading", { name: "Import Show 1/2", exact: true }),
	).toBeVisible();
	await page.getByRole("button", { name: "Next Show", exact: true }).click();
	await expect(sourceId(page)).toHaveText("Source 6");
	await page.reload();
	await launch(page);
	await expect(sourceId(page)).toHaveText("Source 9");
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.getByRole("button", { name: /^needs review/ }).click();
	await expect(sourceId(page)).toHaveText("Source 6");
	await expect(
		page.getByRole("heading", { name: "Import Show 2/2", exact: true }),
	).toBeVisible();
	await page
		.getByRole("button", { name: "Back to start", exact: true })
		.click();
	await expect(sourceId(page)).toHaveText("Source 4");
	await expect(
		page.getByRole("button", { name: "Back to start", exact: true }),
	).toBeHidden();
	await expect(
		page.getByRole("heading", { name: "Import Show 1/2", exact: true }),
	).toBeVisible();
	expect(state.posts).toBe(0);
});

for (const repeated of [false, true])
	test(`Save reduces counts, excludes imported rows, and final Save closes (200=${repeated})`, async ({
		page,
	}) => {
		state.alreadyImported = repeated;
		await page.getByRole("button", { name: /^ID / }).click();
		await launch(page);
		await expect(save(page)).toBeEnabled();
		await save(page).click();
		await expect(sourceId(page)).toHaveText("Source 9");
		await expect(
			page.getByRole("button", { name: "Back to start", exact: true }),
		).toBeHidden();
		await expect(save(page)).toBeEnabled();
		await save(page).click();
		await expect(page.getByRole("dialog")).toBeHidden();
		await expect(
			page.getByRole("button", { name: /^ready for import/ }),
		).toBeDisabled();
		await expect(
			page.getByRole("button", { name: /^ready for import/ }).locator("span"),
		).toHaveCount(0);
		expect(state.posts).toBe(2);
		await expect.poll(() => state.listReads).toBe(3);
		await expect(page.locator("tbody tr").first()).toContainText("Ready 9");
	});

test("dirty Cancel and arrow require confirmation; reverting clears dirty state", async ({
	page,
}) => {
	await launch(page);
	await expect(save(page)).toBeEnabled();
	for (const action of ["Cancel", "Next Show"]) {
		await page.getByLabel("title", { exact: true }).fill("Draft");
		const button = page.getByRole("button", { name: action, exact: true });
		await button.click();
		await expect(page.getByRole("alertdialog")).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Keep editing" }),
		).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(button).toBeFocused();
		await expect(sourceId(page)).toHaveText("Source 2");
	}
	await page.getByRole("button", { name: "Next Show" }).click();
	await page.getByRole("button", { name: "Discard changes" }).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await page.getByLabel("title", { exact: true }).fill("Changed");
	await page
		.getByRole("button", { name: "Back to start", exact: true })
		.click();
	await expect(page.getByRole("alertdialog")).toBeVisible();
	await page.getByRole("button", { name: "Keep editing", exact: true }).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await page.getByLabel("title", { exact: true }).fill("Ready 9");
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.getByRole("dialog")).toBeHidden();
	expect(state.posts).toBe(0);
});

test("pending Save blocks duplicates, navigation, dismissal, and background refresh; failure retries", async ({
	page,
}) => {
	state.hold = true;
	state.failSave = true;
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await page.getByLabel("title", { exact: true }).fill("Retained draft");
	await save(page).click();
	await expect.poll(() => Boolean(state.release)).toBe(true);
	for (const name of ["Importing…", "Cancel", "Next Show", "Close"])
		await expect(
			page.getByRole("button", { name, exact: true }),
		).toBeDisabled();
	await page.keyboard.press("Escape");
	await expect(sourceId(page)).toHaveText("Source 2");
	await expect(
		page.locator("button").filter({ hasText: /^Refresh Mixcloud$/ }),
	).toBeDisabled();
	await page.evaluate(() =>
		document
			.querySelector("form")
			?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
	);
	expect(state.posts).toBe(1);
	expect(state.refreshPosts).toBe(0);
	state.release?.();
	await expect(page.getByRole("alert")).toBeVisible();
	await expect(page.getByLabel("title", { exact: true })).toHaveValue(
		"Retained draft",
	);
	state.hold = false;
	state.failSave = false;
	await save(page).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	expect(state.posts).toBe(2);
});

test("a committed Save advances despite reload failure and retains local tracking until retry", async ({
	page,
}) => {
	await launch(page);
	await expect(save(page)).toBeEnabled();
	state.failReload = true;
	await save(page).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await expect(
		page.getByRole("button", { name: "Back to start", exact: true }),
	).toBeHidden();
	await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
	await page.getByRole("button", { name: "Close", exact: true }).click();
	await expect(page.getByRole("alert")).toContainText("Change saved, but");
	await launch(page);
	await expect(sourceId(page)).toHaveText("Source 9");
	await page.getByRole("button", { name: "Close", exact: true }).click();
	state.failReload = false;
	await page.getByRole("button", { name: "Reload import list" }).click();
	await expect(page.getByRole("alert")).toHaveCount(0);
	expect(state.posts).toBe(1);
});

for (const path of ["close", "escape", "backdrop"])
	test(`dirty ${path} protects edits and closure restores launcher focus`, async ({
		page,
	}) => {
		await launch(page);
		await expect(save(page)).toBeEnabled();
		await page.getByLabel("title", { exact: true }).fill("Draft");
		if (path === "close")
			await page.getByRole("button", { name: "Close", exact: true }).click();
		if (path === "escape") await page.keyboard.press("Escape");
		if (path === "backdrop")
			await page
				.getByRole("button", { name: "Cancel form" })
				.click({ position: { x: 2, y: 2 } });
		await expect(page.getByRole("alertdialog")).toBeVisible();
		await page.getByRole("button", { name: "Discard changes" }).click();
		await expect(page.getByRole("dialog")).toBeHidden();
		await expect(
			page.getByRole("button", { name: /^ready for import/ }),
		).toBeFocused();
	});

for (const width of [390, 320])
	test(`queue actions and keyboard focus stay reachable at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await launch(page);
		await expect(save(page)).toBeEnabled();
		await page
			.getByRole("button", { name: "Cancel", exact: true })
			.scrollIntoViewIfNeeded();
		await expect(
			page.getByRole("button", { name: "Cancel", exact: true }),
		).toBeVisible();
		const next = page.getByRole("button", { name: "Next Show" });
		await next.focus();
		await page.keyboard.press("Tab");
		await expect(
			page.getByRole("button", { name: "Close", exact: true }),
		).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await expect(next).toBeFocused();
		const bounds = await next.boundingBox();
		expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
	});

test("an older post-import reload cannot overwrite a later committed import", async ({
	page,
}) => {
	let releaseOlder: (() => void) | undefined;
	await page.route("**/api/admin/mixcloud-imports", async (route) => {
		state.listReads++;
		const snapshot = structuredClone(state.rows);
		if (state.listReads === 2)
			await new Promise<void>((resolve) => {
				releaseOlder = resolve;
			});
		await route.fulfill({ json: snapshot });
	});
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await expect.poll(() => Boolean(releaseOlder)).toBe(true);
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	await expect(page.getByRole("dialog")).toBeHidden();
	await expect.poll(() => state.listReads).toBe(3);
	const tableBeforeStaleResponse = await page.locator("tbody").textContent();
	const oldResponse = page.waitForResponse(async (response) => {
		if (!response.url().endsWith("/api/admin/mixcloud-imports")) return false;
		const rows = await response.json();
		return rows.some(
			(row: MixcloudImportAdminRow) =>
				row.id === 9 && row.show_id === undefined,
		);
	});
	releaseOlder?.();
	await (await oldResponse).finished();
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
	);
	await expect(
		page.getByRole("button", { name: /^ready for import/ }).locator("span"),
	).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: /^ready for import/ }),
	).toBeDisabled();
	await expect
		.poll(() => page.locator("tbody").textContent())
		.toBe(tableBeforeStaleResponse);
});

test("success toast shows saved metadata, resets for the next save, fades and dismisses", async ({
	page,
}) => {
	await page.clock.install();
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	const toast = page
		.getByRole("status")
		.filter({ hasText: "Successfully added show." });
	await expect(toast).toContainText("Ready 2");
	await expect(toast).toContainText("Known DJ");
	await expect(toast).not.toContainText("seconds");
	const chip = toast.getByRole("listitem");
	await expect(chip).toHaveText(fixtureTags[0].title);
	await expect(chip).toHaveCSS("background-color", "rgb(170, 187, 204)");
	await page.clock.fastForward(3000);
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	await expect(toast).toContainText("Ready 9");
	await page.clock.fastForward(3999);
	await expect(toast.locator("..")).toHaveCSS("opacity", "1");
	await page.clock.fastForward(251);
	await expect(toast).toHaveCount(0);
});

test("success toast pauses while hovered and resumes after leaving", async ({
	page,
}) => {
	await page.clock.install();
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	const toast = page
		.getByRole("status")
		.filter({ hasText: "Successfully added show." });
	await page.clock.fastForward(3000);
	await toast.hover();
	await page.clock.fastForward(10000);
	await expect(toast).toBeVisible();
	await expect(toast.locator("..")).toHaveCSS("opacity", "1");
	await page.mouse.move(0, 0);
	await page.clock.fastForward(999);
	await expect(toast.locator("..")).toHaveCSS("opacity", "1");
	await page.clock.fastForward(251);
	await expect(toast).toHaveCount(0);
});

test("success toast close button dismisses immediately", async ({ page }) => {
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	await page.getByRole("button", { name: "Dismiss notification" }).click();
	await expect(page.getByText(/Successfully added show./)).toHaveCount(0);
});

test("source tag JSON replaces tag keys in the database table", async ({
	page,
}) => {
	const headers = page.getByRole("columnheader");
	const labels = await headers.allTextContents();
	const keysIndex = labels.findIndex((label) =>
		label.startsWith("mixcloud_tag_json"),
	);
	expect(keysIndex).toBeGreaterThanOrEqual(0);
	expect(labels.some((label) => label.startsWith("mixcloud_tag_keys"))).toBe(
		false,
	);
	const row = page
		.locator("tbody tr")
		.filter({ has: page.getByRole("cell", { name: "Source 2", exact: true }) });
	const jsonCell = row.getByRole("cell").nth(keysIndex);
	await expect(jsonCell).toHaveText(
		JSON.stringify(importRows[0]?.mixcloud_tags),
	);
	await page
		.getByRole("textbox", { name: "Search Mixcloud" })
		.fill("MiXeD Genre");
	await expect(row).toBeVisible();
	await page.getByRole("button", { name: /^mixcloud_tag_json/ }).click();
	await expect(headers.nth(keysIndex)).toHaveAttribute(
		"aria-sort",
		"ascending",
	);
});

test("previous arrow revisits skipped items and protects edits", async ({
	page,
}) => {
	await launch(page);
	const previous = page.getByRole("button", { name: "Previous Show" });
	await expect(previous).toBeDisabled();
	await page.getByRole("button", { name: "Next Show" }).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await expect(save(page)).toBeEnabled();
	await page.getByLabel("title", { exact: true }).fill("Draft");
	await previous.click();
	await expect(page.getByRole("alertdialog")).toBeVisible();
	await page.getByRole("button", { name: "Keep editing" }).click();
	await expect(previous).toBeFocused();
	await previous.click();
	await page.getByRole("button", { name: "Discard changes" }).click();
	await expect(sourceId(page)).toHaveText("Source 2");
	await expect(previous).toBeDisabled();
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	await expect(sourceId(page)).toHaveText("Source 9");
	await expect(previous).toBeDisabled();
	expect(state.posts).toBe(1);
});

test("empty DJ selection highlights label and box until a DJ is selected", async ({
	page,
}) => {
	await launch(page);
	await expect(save(page)).toBeEnabled();
	await page
		.getByRole("button", { name: "Remove Known DJ", exact: true })
		.click();
	const input = page.getByRole("combobox", { name: "Search DJs" });
	const label = page.locator(`label[for="${await input.getAttribute("id")}"]`);
	await expect(input).toHaveAttribute("aria-invalid", "true");
	await expect(label).toHaveCSS("color", "rgb(255, 44, 44)");
	await expect(input.locator("../..")).toHaveCSS(
		"border-color",
		"rgb(255, 44, 44)",
	);
	await input.fill("Known");
	await page.getByRole("option", { name: "Known DJ", exact: true }).click();
	await expect(input).not.toHaveAttribute("aria-invalid", "true");
	await expect(label).toHaveCSS("color", "rgb(17, 17, 17)");
	await expect(input.locator("../..")).toHaveCSS(
		"border-color",
		"rgb(0, 0, 0)",
	);
});

test("row Import opens only that pending show and removes its action after saving", async ({
	page,
}) => {
	const linkedRow = page.locator("tbody tr").filter({ hasText: "Ready 1" });
	await expect(
		linkedRow.getByRole("button", { name: "Import", exact: true }),
	).toHaveCount(0);
	const row = page.locator("tbody tr").filter({ hasText: "Review 4" });
	const action = row.getByRole("button", { name: "Import", exact: true });
	await action.click();
	await expect(sourceId(page)).toHaveText("Source 4");
	await expect(
		page.getByRole("button", { name: "Back to start", exact: true }),
	).toBeHidden();
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(action).toBeFocused();
	await action.click();
	await expect(save(page)).toBeEnabled();
	await save(page).click();
	await expect(page.getByRole("dialog")).toBeHidden();
	await expect(action).toHaveCount(0);
	expect(state.posts).toBe(1);
});

test("review date and unmatched DJ warnings share red styling at desktop and phone widths", async ({
	page,
}) => {
	state.rows = [
		{ ...review(4), decoded_djs: ["Peacetime Product"] },
		review(6),
	];
	await page.reload();
	await page.getByRole("button", { name: /^needs review/ }).click();
	const date = page.locator("#import-show-date");
	const warning = page.getByText("Unable to parse date automatically", {
		exact: true,
	});
	const unmatched = page.getByText("Unmatched DJs: Peacetime Product", {
		exact: true,
	});
	await expect(warning).toBeVisible();
	await expect(unmatched).toBeVisible();
	await expect(
		page.getByText("Type to search. Press Tab to accept the gray completion.", {
			exact: true,
		}),
	).toBeHidden();
	await expect(page.getByRole("heading").locator("span")).toHaveCSS(
		"font-weight",
		"400",
	);
	await expect(date).toHaveCSS("border-top-color", "rgb(255, 44, 44)");
	await expect(date).toHaveCSS("color", "rgb(255, 44, 44)");
	await expect(warning).toHaveCSS("color", "rgb(255, 44, 44)");
	await expect(unmatched).toHaveCSS("color", "rgb(255, 44, 44)");
	for (const width of [1280, 390, 320]) {
		await page.setViewportSize({ width, height: 900 });
		await page.screenshot({ path: `/tmp/mixcloud-progress-${width}.png` });
		await expect(
			page.getByRole("heading", { name: "Import Show 1/2", exact: true }),
		).toBeVisible();
	}
});

for (const width of [1280, 390, 320]) {
	test(`back button expands left and stays clickable at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await launch(page);
		await page.getByRole("button", { name: "Next Show" }).click();
		const back = page.getByRole("button", {
			name: "Back to start",
			exact: true,
		});
		await page.mouse.move(0, 0);
		const resting = await back.boundingBox();
		if (!resting) throw new Error("Back button missing");
		const close = await page
			.getByRole("button", { name: "Close", exact: true })
			.boundingBox();
		if (!close) throw new Error("Close button missing");
		expect(close.x - (resting.x + resting.width)).toBeCloseTo(8, 0);
		expect(resting.width).toBe(42);
		const restingIcon = await back.locator("[aria-hidden]").boundingBox();
		await expect(back).toHaveCSS("border-radius", "0px");
		await expect(back).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
		await expect(back.locator("svg")).toHaveCSS("width", "24px");
		await expect(back.locator("svg")).toHaveCSS("height", "24px");
		await expect(back.locator("use")).toHaveAttribute(
			"href",
			/restart.*\.svg#restart$/,
		);
		await expect(back.locator("svg")).toHaveCSS("stroke-width", "1.5px");
		const iconUrl = await back.locator("use").getAttribute("href");
		if (!iconUrl) throw new Error("Missing restart SVG URL");
		const iconResponse = await page.request.get(
			iconUrl.split("#")[0] ?? iconUrl,
		);
		expect(iconResponse.ok()).toBe(true);
		expect(iconResponse.headers()["content-type"]).toContain("image/svg+xml");
		await back.hover();
		await expect(back.locator("svg")).toHaveCSS("stroke-width", "2.5px");
		await expect(back).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
		await expect(back.locator("[aria-hidden]")).toBeVisible();
		const expanded = await back.boundingBox();
		if (!expanded) throw new Error("Expanded back button missing");
		expect(expanded.width).toBeGreaterThan(resting.width);
		await expect(back.locator("svg")).toHaveCSS("transform", "none");
		const expandedIcon = await back.locator("[aria-hidden]").boundingBox();
		expect(expandedIcon?.x).toBeCloseTo(restingIcon?.x ?? 0, 0);
		expect(expandedIcon?.y).toBeCloseTo(restingIcon?.y ?? 0, 0);
		expect(expanded.x + expanded.width).toBeCloseTo(
			resting.x + resting.width,
			0,
		);
		expect(expanded.x).toBeGreaterThanOrEqual(0);
		await page.screenshot({ path: `/tmp/back-import-${width}.png` });
		await back.click({ position: { x: 8, y: 20 } });
		await expect(sourceId(page)).toHaveText("Source 2");
		await page.getByRole("button", { name: "Next Show" }).click();
		await page.mouse.move(0, 0);
		await page.keyboard.press("Tab");
		await back.focus();
		expect((await back.boundingBox())?.width).toBeGreaterThan(42);
		await back.press("Enter");
		await expect(sourceId(page)).toHaveText("Source 2");
	});
}

for (const width of [1280, 390, 320]) {
	test(`exclusion saves incomplete metadata and can be reopened for import at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await launch(page, "needs review");
		const checkbox = page.getByRole("checkbox", {
			name: "Don't import",
			exact: true,
		});
		const fields = page.locator("fieldset[data-excluded]");
		await expect(page.locator("#import-show-title")).toBeVisible();
		const height = (await fields.boundingBox())?.height;
		await checkbox.check();
		await expect(page.locator("#import-show-title")).toBeDisabled();
		expect((await fields.boundingBox())?.height).toBe(height);
		await expect(fields).toHaveCSS("opacity", "0.5");
		await expect(page.locator("#import-exclusion-help")).toHaveCSS(
			"color",
			"rgb(85, 85, 85)",
		);
		await page.screenshot({ path: `/tmp/mixcloud-exclusion-${width}.png` });
		state.failSave = true;
		await page.getByRole("button", { name: "Save", exact: true }).click();
		await expect(page.getByRole("alert")).toContainText("Save failed");
		await expect(checkbox).toBeChecked();
		state.failSave = false;
		await page.getByRole("button", { name: "Save", exact: true }).click();
		await expect(sourceId(page)).toHaveText("Source 6");
		expect(state.posts).toBe(0);
		await page.getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(
			page.getByRole("button", { name: /^needs review/ }),
		).toContainText("1");
		const row = page.locator("tbody tr").filter({ hasText: "Source 4" });
		await row.getByRole("button", { name: "Import", exact: true }).click();
		await expect(checkbox).toBeChecked();
		await checkbox.uncheck();
		await expect(save(page)).toBeEnabled();
		await save(page).click();
		await expect(page.getByRole("dialog")).toBeHidden();
		expect(state.posts).toBe(1);
		expect(state.rows.find((row) => row.id === 4)?.excluded_from_import).toBe(
			false,
		);
	});
}

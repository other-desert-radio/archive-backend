import { randomUUID } from "node:crypto";
import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { test as base } from "./auth-fixtures.js";

type Tag = {
	id: number;
	title: string;
	color: string;
	reviewed: boolean;
	mixcloud_key?: string;
	mixcloud_url?: string;
};
const loadTag = async (
	request: APIRequestContext,
	id: number,
): Promise<Tag> => {
	const response = await request.get("/api/admin/tags");
	expect(response.ok()).toBeTruthy();
	return (await response.json()).find((tag: Tag) => tag.id === id);
};
const row = (page: Page, resource: string, id: number) =>
	page
		.getByRole("table", { name: resource, exact: true })
		.getByRole("row")
		.filter({
			has: page
				.locator("td:nth-child(2)")
				.filter({ hasText: new RegExp(`^${id}$`) }),
		});
const open = async (page: Page, id: number) => {
	await row(page, "Tags", id)
		.getByRole("button", { name: "Edit", exact: true })
		.click();
	const form = page.getByRole("dialog", { name: "Edit Tag", exact: true });
	await expect(form).toBeVisible();
	return form;
};
const save = async (page: Page) => {
	const response = page.waitForResponse(
		(r) =>
			r.url().endsWith("/api/admin/modify-tag") &&
			r.request().method() === "POST",
	);
	await page.getByRole("button", { name: "Save", exact: true }).click();
	expect((await response).status()).toBe(200);
	await expect(
		page.getByRole("dialog", { name: "Edit Tag", exact: true }),
	).toBeHidden();
};
const test = base.extend<{ tag: Tag; linked: { dj: number; show: number } }>({
	tag: async ({ request }, use) => {
		const response = await request.post("/api/admin/create-tag", {
			data: {
				title: `Integration Tag ${randomUUID()}`,
				mixcloud_key: `/genres/original-${randomUUID()}/`,
				mixcloud_url: "https://example.test/original",
			},
		});
		expect(response.status()).toBe(201);
		await use(await response.json());
	},
	linked: async ({ request, tag }, use) => {
		const djResponse = await request.post("/api/admin/create-dj", {
			multipart: {
				title: `Tag DJ ${randomUUID()}`,
				bio: "Tag editor fixture",
				tags: tag.title,
			},
		});
		expect(djResponse.status()).toBe(201);
		const dj = await djResponse.json();
		const showResponse = await request.post("/api/admin/create-show", {
			data: {
				mixcloud_image_small: "https://example.test/small.jpg",
				mixcloud_image_large: "https://example.test/large.jpg",
				title: `Tag Show ${randomUUID()}`,
				date: "2026-09-01",
				duration: 3600,
				url: "https://www.mixcloud.com/odr/show/",
				djs: [dj.id],
				tags: [tag.title],
			},
		});
		expect(showResponse.status()).toBe(201);
		const show = await showResponse.json();
		await use({ dj: dj.id, show: show.id });
	},
});
test.use({
	baseURL: process.env.E2E_BASE_URL ?? "http://api:3000",
});
test.beforeEach(async ({ page, tag }) => {
	await page.goto("/#tags");
	await page.getByRole("button", { name: "table", exact: true }).click();
	await expect(row(page, "Tags", tag.id)).toBeVisible();
});

for (const [field, value] of [
	["title", "Edited"],
	["color", "#AbC123"],
	["mixcloud-key", `/genres/edited-${randomUUID()}/`],
	["mixcloud-url", "https://example.test/edited"],
] as const) {
	test(`prefills and persists ${field} through reload and reopening`, async ({
		page,
		request,
		tag,
	}) => {
		const form = await open(page, tag.id);
		for (const [name, original] of [
			["title", tag.title],
			["color", tag.color],
			["mixcloud-key", tag.mixcloud_key],
			["mixcloud-url", tag.mixcloud_url],
		])
			await expect(page.locator(`#edit-tag-${name}`)).toHaveValue(
				original ?? "",
			);
		await expect(
			form.getByText("Saving marks this tag reviewed"),
		).toBeVisible();
		const next = field === "title" ? `${value} ${randomUUID()}` : value;
		await page.locator(`#edit-tag-${field}`).fill(next);
		await save(page);
		const key = field.replaceAll("-", "_");
		expect(await loadTag(request, tag.id)).toEqual({
			...tag,
			[key]: next,
			reviewed: true,
		});
		await page.reload();
		await open(page, tag.id);
		await expect(page.locator(`#edit-tag-${field}`)).toHaveValue(next);
	});
}
for (const count of [0, 1, 3, 7]) {
	test(`shows ${count} impacted shows inline in the edit subtitle`, async ({
		page,
		tag,
	}) => {
		await page.route(`**/api/admin/tags/${tag.id}/delete-impact`, (route) =>
			route.fulfill({
				json: {
					tag,
					shows: Array.from({ length: count }, (_, id) => ({
						id,
						title: `Show ${id}`,
					})),
					djs: [],
				},
			}),
		);
		const form = await open(page, tag.id);
		await expect(
			form.getByText(
				`Renaming here will attempt to rename on mixcloud as well. ${count} ${count === 1 ? "show" : "shows"} will be impacted.`,
				{ exact: true },
			),
		).toBeVisible();
		const list = form.getByRole("list", { name: "Impacted shows" });
		if (count === 0) {
			await expect(list).toHaveCount(0);
		} else {
			await expect(list.getByRole("listitem")).toHaveText(
				Array.from({ length: count }, (_, id) => `Show ${id}`),
			);
		}
	});
}

for (const width of [1280, 390, 320]) {
	test(`impacted shows scroll after five rows at ${width}px`, async ({
		page,
		tag,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		const shows = Array.from({ length: 8 }, (_, id) => ({
			id,
			title: `Show ${id} ${"long title ".repeat(12)}`,
			mixcloud_key: `/odr/impacted-show-${id}/`,
		}));
		await page.route(`**/api/admin/tags/${tag.id}/delete-impact`, (route) =>
			route.fulfill({ json: { tag, shows, djs: [] } }),
		);
		const form = await open(page, tag.id);
		const list = form.getByRole("list", { name: "Impacted shows" });
		await expect(list.getByRole("listitem")).toHaveCount(8);
		await page.evaluate(() => document.fonts.ready);
		const dimensions = await list.evaluate((node) => ({
			height: node.clientHeight,
			rowHeight: node.firstElementChild?.getBoundingClientRect().height ?? 0,
			scrollHeight: node.scrollHeight,
			width: node.clientWidth,
			scrollWidth: node.scrollWidth,
		}));
		expect(dimensions.height).toBeCloseTo(dimensions.rowHeight * 5, 0);
		expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.height);
		expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width);
		await expect(form.getByText(/8 shows will be impacted/)).toBeVisible();
		const link = list.getByRole("link").first();
		await expect(link).toHaveAttribute(
			"href",
			"https://www.mixcloud.com/odr/impacted-show-0/",
		);
		await expect(link).toHaveAttribute("target", "_blank");
		await expect(link).toHaveAttribute("rel", "noreferrer");
		await expect(link).toContainText("↗");
		await expect(link).toHaveCSS("color", "rgb(136, 136, 136)");
		await expect(list.getByRole("listitem").first()).toHaveAttribute(
			"title",
			shows[0].title,
		);
		await page.screenshot({ path: `/tmp/edit-tag-impact-${width}.png` });
		await list.focus();
		await list.press("End");
		await expect
			.poll(() => list.evaluate((node) => node.scrollTop))
			.toBeGreaterThan(0);
		const last = await list.getByRole("listitem").last().boundingBox();
		const bounds = await list.boundingBox();
		expect(
			last && bounds && last.y + last.height <= bounds.y + bounds.height + 1,
		).toBe(true);
		await expect
			.poll(() => form.evaluate((node) => node.scrollWidth <= node.clientWidth))
			.toBe(true);
		const cancel = form.getByRole("button", { name: "Cancel", exact: true });
		await cancel.scrollIntoViewIfNeeded();
		await expect(cancel).toBeInViewport();
		await cancel.click();
		await expect(form).toBeHidden();
	});
}

test("shows impact loading and failure feedback and retries on reopening", async ({
	page,
	tag,
}) => {
	let fail: (() => void) | undefined;
	await page.route(
		`**/api/admin/tags/${tag.id}/delete-impact`,
		async (route) => {
			await new Promise<void>((resolve) => {
				fail = resolve;
			});
			await route.fulfill({
				status: 500,
				json: { error: "Internal Server Error" },
			});
		},
	);
	const form = await open(page, tag.id);
	await expect(form.getByText(/Loading show impact…/)).toBeVisible();
	await expect.poll(() => Boolean(fail)).toBe(true);
	fail?.();
	await expect(
		form.getByText(/Show impact unavailable\. Reopen to retry\./),
	).toBeVisible();
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.unroute(`**/api/admin/tags/${tag.id}/delete-impact`);
	await open(page, tag.id);
	await expect(form.getByText(/0 shows will be impacted\./)).toBeVisible();
});

test("previews valid colors, disables reverted saves, and clears metadata", async ({
	page,
	request,
	tag,
}) => {
	const form = await open(page, tag.id);
	await form.getByLabel("Choose tag color").fill("#112233");
	await expect(page.locator("#edit-tag-color")).toHaveValue("#112233");
	await page.locator("#edit-tag-title").fill("Preview");
	await expect(
		form.getByRole("status", { name: "Tag color preview" }),
	).toHaveText("Preview");
	await expect(form.getByRole("status").locator("span")).toHaveCSS(
		"background-color",
		"rgb(17, 34, 51)",
	);
	await page.locator("#edit-tag-color").fill("#445566");
	await expect(form.getByLabel("Choose tag color")).toHaveValue("#445566");
	await expect(form.getByRole("status").locator("span")).toHaveCSS(
		"background-color",
		"rgb(68, 85, 102)",
	);
	await page.locator("#edit-tag-color").fill("#fff");
	await expect(form.getByRole("status")).toHaveText(
		"Enter a valid hex color to preview",
	);
	await page.locator("#edit-tag-color").fill(tag.color);
	await page.locator("#edit-tag-title").fill(tag.title);
	await expect(
		form.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	expect(await loadTag(request, tag.id)).toEqual(tag);
	await page.locator("#edit-tag-mixcloud-key").fill("");
	await page.locator("#edit-tag-mixcloud-url").fill("");
	await save(page);
	expect(await loadTag(request, tag.id)).toEqual({
		id: tag.id,
		title: tag.title,
		color: tag.color,
		reviewed: true,
	});
	await page.reload();
	await open(page, tag.id);
	await expect(page.locator("#edit-tag-mixcloud-key")).toHaveValue("");
	await expect(page.locator("#edit-tag-mixcloud-url")).toHaveValue("");
});
test("rejects invalid fields locally and retains duplicate-title drafts after server rejection", async ({
	page,
	request,
	tag,
}) => {
	let calls = 0;
	page.on("request", (r) => {
		if (r.url().endsWith("/api/admin/modify-tag")) calls++;
	});
	const form = await open(page, tag.id);
	for (const [field, bad, good] of [
		["title", " ", tag.title],
		["color", "#fff", tag.color],
		["mixcloud-url", "ftp://example.test", tag.mixcloud_url ?? ""],
		["mixcloud-url", "relative", tag.mixcloud_url ?? ""],
	]) {
		await page.locator(`#edit-tag-${field}`).fill(bad);
		await form.getByRole("button", { name: "Save", exact: true }).click();
		await expect(form.getByRole("alert")).toBeVisible();
		await page.locator(`#edit-tag-${field}`).fill(good);
	}
	expect(calls).toBe(0);
	expect(await loadTag(request, tag.id)).toEqual(tag);
	const duplicate = `Duplicate ${randomUUID()}`;
	expect(
		(
			await request.post("/api/admin/create-tag", {
				data: { title: duplicate },
			})
		).status(),
	).toBe(201);
	await page.locator("#edit-tag-title").fill(` ${duplicate.toUpperCase()} `);
	await form.getByRole("button", { name: "Save", exact: true }).click();
	await expect(form.getByRole("alert")).toContainText(
		"Choose a different title",
	);
	await expect(page.locator("#edit-tag-title")).toHaveValue(
		` ${duplicate.toUpperCase()} `,
	);
	expect(await loadTag(request, tag.id)).toEqual(tag);
});
test("all dismissal paths protect dirty values, restore focus, discard, revert, and reopen cleanly", async ({
	page,
	request,
	tag,
}) => {
	for (const dismiss of ["Cancel", "Close", "Escape", "backdrop"]) {
		const form = await open(page, tag.id);
		await page.locator("#edit-tag-title").fill("Unsaved");
		if (dismiss === "Escape")
			await page.locator("#edit-tag-title").press("Escape");
		else if (dismiss === "backdrop")
			await page
				.getByRole("button", { name: "Cancel form", exact: true })
				.click({ position: { x: 2, y: 2 } });
		else await form.getByRole("button", { name: dismiss, exact: true }).click();
		const confirmation = page.getByRole("alertdialog");
		await expect(
			confirmation.getByRole("button", { name: "Keep editing" }),
		).toBeFocused();
		await confirmation.getByRole("button", { name: "Keep editing" }).click();
		await expect(page.locator("#edit-tag-title")).toHaveValue("Unsaved");
		await page.locator("#edit-tag-title").fill(tag.title);
		await form.getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(form).toBeHidden();
		await expect(
			row(page, "Tags", tag.id).getByRole("button", { name: "Edit" }),
		).toBeFocused();
	}
	let form = await open(page, tag.id);
	await page.locator("#edit-tag-mixcloud-key").fill("draft");
	await form.getByRole("button", { name: "Close", exact: true }).click();
	await page.keyboard.press("Escape");
	await expect(page.locator("#edit-tag-mixcloud-key")).toHaveValue("draft");
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await page
		.getByRole("button", { name: "Discard changes", exact: true })
		.click();
	form = await open(page, tag.id);
	await expect(page.locator("#edit-tag-mixcloud-key")).toHaveValue(
		tag.mixcloud_key ?? "",
	);
	await form.getByRole("button", { name: "Close", exact: true }).click();
	await expect(form).toBeHidden();
	expect(await loadTag(request, tag.id)).toEqual(tag);
});
test("failed saves retain values; pending saves block dismissal and duplicate submission", async ({
	page,
	request,
	tag,
}) => {
	let release: (() => void) | undefined;
	let calls = 0;
	await page.route("**/api/admin/modify-tag", async (route) => {
		calls++;
		if (calls === 1)
			return route.fulfill({
				status: 500,
				contentType: "application/json",
				body: '{"error":"Internal Server Error"}',
			});
		await new Promise<void>((resolve) => {
			release = resolve;
		});
		await route.continue();
	});
	const form = await open(page, tag.id);
	const title = `Retained ${randomUUID()}`;
	await page.locator("#edit-tag-title").fill(title);
	await form.getByRole("button", { name: "Save", exact: true }).click();
	await expect(form.getByRole("alert")).toContainText("Tag could not be saved");
	await expect(page.locator("#edit-tag-title")).toHaveValue(title);
	expect(await loadTag(request, tag.id)).toEqual(tag);
	await form.getByRole("button", { name: "Save", exact: true }).click();
	await expect(form.getByRole("button", { name: "Saving…" })).toBeDisabled();
	for (const name of ["Close", "Cancel"])
		await expect(
			form.getByRole("button", { name, exact: true }),
		).toBeDisabled();
	await expect(
		page.getByRole("button", { name: "Cancel form" }),
	).toBeDisabled();
	await expect(page.locator("#edit-tag-title")).toBeDisabled();
	await page.keyboard.press("Escape");
	await form
		.locator("form")
		.evaluate((node) =>
			node.dispatchEvent(
				new Event("submit", { bubbles: true, cancelable: true }),
			),
		);
	expect(calls).toBe(2);
	await expect(form).toBeVisible();
	await expect.poll(() => release !== undefined).toBe(true);
	release?.();
	await expect(form).toBeHidden();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	expect((await loadTag(request, tag.id)).title).toBe(title);
});
test("returning to linked DJ and Show views reloads the updated chip", async ({
	page,
	tag,
	linked,
}) => {
	await open(page, tag.id);
	const title = `Linked ${randomUUID()}`;
	await page.locator("#edit-tag-title").fill(title);
	await page.locator("#edit-tag-color").fill("#112233");
	await save(page);
	for (const [resource, id] of [
		["DJs", linked.dj],
		["Shows", linked.show],
	] as const) {
		await page.locator(`a[href="#${resource.toLowerCase()}"]`).click();
		await page.getByRole("button", { name: "table", exact: true }).click();
		await row(page, resource, id)
			.getByRole("button", { name: "Edit", exact: true })
			.click();
		const form = page.getByRole("dialog", {
			name: `Edit ${resource === "DJs" ? "DJ" : "Show"}`,
			exact: true,
		});
		const chip = form.getByRole("button", {
			name: `Remove ${title}`,
			exact: true,
		});
		await expect(chip).toBeVisible();
		await expect(chip.locator("..")).toHaveCSS(
			"background-color",
			"rgb(17, 34, 51)",
		);
		await form.getByRole("button", { name: "Cancel", exact: true }).click();
	}
});
for (const width of [390, 320])
	test(`fits ${width}px with reachable actions and trapped focus`, async ({
		page,
		tag,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		const form = await open(page, tag.id);
		await expect
			.poll(() => form.evaluate((node) => node.scrollWidth <= node.clientWidth))
			.toBe(true);
		const cancel = form.getByRole("button", { name: "Cancel", exact: true });
		await cancel.focus();
		await page.keyboard.press("Tab");
		await expect(
			form.getByRole("button", { name: "Close", exact: true }),
		).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await expect(cancel).toBeFocused();
		await form
			.getByRole("button", { name: "Save", exact: true })
			.scrollIntoViewIfNeeded();
		await expect(
			form.getByRole("button", { name: "Save", exact: true }),
		).toBeInViewport();
		await cancel.click();
		await expect(form).toBeHidden();
	});

const renamePartial = {
	error: "Some Mixcloud updates need attention.",
	retryToken: "first-signed-token",
	failures: [
		{
			showId: 7,
			title: "Failed Show",
			url: "https://www.mixcloud.com/odr/a-long-cloudcast-url-to-check-wrapping-on-narrow-screens/",
			reason: "failed",
		},
	],
};
const recoveryDialog = (page: Page) =>
	page.getByRole("alertdialog", {
		name: "Tag rename needs attention",
		exact: true,
	});

test("partial rename keeps the edit frozen, retries with renewed state, and refreshes only after a local save", async ({
	page,
	request,
	tag,
}) => {
	const submitted: Record<string, unknown>[] = [];
	let refreshes = 0;
	page.on("request", (request) => {
		if (request.method() === "GET" && request.url().endsWith("/api/admin/tags"))
			refreshes++;
	});
	await page.route("**/api/admin/modify-tag", async (route) => {
		const payload: Record<string, unknown> = route.request().postDataJSON();
		submitted.push(payload);
		if (submitted.length < 3) {
			await route.fulfill({
				status: 409,
				json: {
					...renamePartial,
					retryToken:
						submitted.length === 1
							? "first-signed-token"
							: "second-signed-token",
				},
			});
		} else {
			// Provider behavior is simulated; save the same metadata through the real local API.
			const { retryToken: _retryToken, ...metadata } = payload;
			await route.fulfill({
				response: await route.fetch({ postData: JSON.stringify(metadata) }),
			});
		}
	});
	const form = await open(page, tag.id);
	const title = `Retry rename ${randomUUID()}`;
	await page.locator("#edit-tag-title").fill(title);
	await form.getByRole("button", { name: "Save", exact: true }).click();
	const recovery = recoveryDialog(page);
	await expect(recovery).toBeVisible();
	await expect(
		recovery.getByRole("button", { name: "Cancel", exact: true }),
	).toBeFocused();
	await expect(recovery.getByRole("link")).toHaveAttribute(
		"href",
		renamePartial.failures[0].url,
	);
	await expect(page.locator("#edit-tag-title")).toBeDisabled();
	await expect(page.locator("#edit-tag-title")).toHaveValue(title);
	await expect(recovery).toContainText(
		"Successful Mixcloud changes are already visible",
	);
	expect(await loadTag(request, tag.id)).toEqual(tag);
	expect(refreshes).toBe(0);
	await recovery.getByRole("button", { name: "Retry", exact: true }).click();
	await expect.poll(() => submitted.length).toBe(2);
	await recovery.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(recovery).toBeHidden();
	await expect(form).toBeHidden();
	expect(submitted[1]).toEqual({
		...submitted[0],
		retryToken: "first-signed-token",
	});
	expect(submitted[2]).toEqual({
		...submitted[0],
		retryToken: "second-signed-token",
	});
	expect((await loadTag(request, tag.id)).title).toBe(title);
	await expect.poll(() => refreshes).toBe(1);
});

test("rename anyway keeps the original edit, shows retry errors, and blocks pending dismissal and duplicate requests", async ({
	page,
	request,
	tag,
}) => {
	const submitted: Record<string, unknown>[] = [];
	let release: (() => void) | undefined;
	await page.route("**/api/admin/modify-tag", async (route) => {
		const payload: Record<string, unknown> = route.request().postDataJSON();
		submitted.push(payload);
		if (submitted.length === 1) {
			await route.fulfill({ status: 409, json: renamePartial });
		} else if (submitted.length === 2) {
			await route.fulfill({
				status: 400,
				json: { error: "The tag changed. Reload it before retrying." },
			});
		} else {
			await new Promise<void>((resolve) => {
				release = resolve;
			});
			await route.continue();
		}
	});
	const form = await open(page, tag.id);
	const title = `Rename anyway ${randomUUID()}`;
	await page.locator("#edit-tag-title").fill(title);
	await form.getByRole("button", { name: "Save", exact: true }).click();
	const recovery = recoveryDialog(page);
	await recovery.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(
		recovery.getByRole("alert").filter({ hasText: "The tag changed" }),
	).toBeVisible();
	await recovery
		.getByRole("button", { name: "Rename anyway", exact: true })
		.click();
	for (const name of ["Saving…", "Cancel", "Rename anyway"]) {
		await expect(
			recovery.getByRole("button", { name, exact: true }),
		).toBeDisabled();
	}
	await page.keyboard.press("Escape");
	await page
		.getByRole("button", { name: "Dismiss message", exact: true })
		.click({ position: { x: 1, y: 1 } });
	await expect(recovery).toBeVisible();
	expect(submitted).toHaveLength(3);
	expect(submitted[2]).toEqual({ ...submitted[0], action: "rename_anyway" });
	expect(await loadTag(request, tag.id)).toEqual(tag);
	await expect.poll(() => release !== undefined).toBe(true);
	release?.();
	await expect(recovery).toBeHidden();
	await expect(form).toBeHidden();
	expect((await loadTag(request, tag.id)).title).toBe(title);
});

for (const dismissal of ["Cancel", "Escape", "backdrop"] as const) {
	test(`cancelling partial rename via ${dismissal} leaves the archive unchanged without further requests`, async ({
		page,
		request,
		tag,
	}) => {
		let calls = 0;
		await page.route("**/api/admin/modify-tag", async (route) => {
			calls++;
			await route.fulfill({ status: 409, json: renamePartial });
		});
		const form = await open(page, tag.id);
		await page.locator("#edit-tag-title").fill("Cancelled remote rename");
		await form.getByRole("button", { name: "Save", exact: true }).click();
		const recovery = recoveryDialog(page);
		await expect(recovery).toBeVisible();
		if (dismissal === "Cancel")
			await recovery
				.getByRole("button", { name: "Cancel", exact: true })
				.click();
		else if (dismissal === "Escape") await page.keyboard.press("Escape");
		else
			await page
				.getByRole("button", { name: "Dismiss message", exact: true })
				.click({ position: { x: 1, y: 1 } });
		await expect(recovery).toBeHidden();
		await expect(form).toBeHidden();
		expect(calls).toBe(1);
		expect(await loadTag(request, tag.id)).toEqual(tag);
		await expect(
			row(page, "Tags", tag.id).getByRole("button", {
				name: "Edit",
				exact: true,
			}),
		).toBeFocused();
	});
}

for (const width of [1280, 390, 320]) {
	test(`partial rename fits ${width}px with rate-limit guards, reachable actions and trapped focus`, async ({
		page,
		tag,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await page.route("**/api/admin/modify-tag", (route) =>
			route.fulfill({
				status: 409,
				json: {
					...renamePartial,
					failures: [
						{
							...renamePartial.failures[0],
							reason: "rate_limited",
							retryAfter: "2",
						},
					],
				},
			}),
		);
		const form = await open(page, tag.id);
		await page.locator("#edit-tag-title").fill("Rate limited rename");
		await form.getByRole("button", { name: "Save", exact: true }).click();
		const recovery = recoveryDialog(page);
		const retry = recovery.getByRole("button", { name: "Retry", exact: true });
		const anyway = recovery.getByRole("button", {
			name: "Rename anyway",
			exact: true,
		});
		await expect(retry).toBeDisabled();
		await expect(anyway).toBeEnabled();
		await expect(recovery.getByRole("status")).toContainText(
			"Mixcloud rate limit",
		);
		await expect
			.poll(() =>
				recovery.evaluate((node) => node.scrollWidth <= node.clientWidth),
			)
			.toBe(true);
		await anyway.focus();
		await page.keyboard.press("Tab");
		await expect(recovery.getByRole("link")).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await expect(anyway).toBeFocused();
		await anyway.scrollIntoViewIfNeeded();
		await expect(anyway).toBeInViewport();
		await page.screenshot({ path: `/tmp/tag-rename-recovery-${width}.png` });
		await expect(retry).toBeEnabled({ timeout: 5000 });
		await recovery.getByRole("button", { name: "Cancel", exact: true }).click();
	});
}

import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { createDJ, loadDJ } from "./dj-fixtures.js";
import {
	loadShow,
	openShowEditor,
	saveShow,
	showRow,
	test,
} from "./show-fixtures.js";

test.use({ timezoneId: "America/Los_Angeles" });
test.beforeEach(async ({ page, show }) => {
	await page.goto("/#shows");
	await page.getByRole("button", { name: "table", exact: true }).click();
	await expect(showRow(page, show.id)).toBeVisible();
});

for (const [field, value] of [
	["title", "Changed title"],
	["date", "2025-01-02"],
	["duration", "2:00:01"],
	["mixcloud_image_small", "https://example.test/replacement-small.jpg"],
	["mixcloud_image_large", "https://example.test/replacement.jpg"],
	["url", "https://www.mixcloud.com/odr/replacement/"],
] as const) {
	test(`edits ${field} and persists through reload and reopening`, async ({
		page,
		request,
		show,
	}) => {
		await openShowEditor(page, show.id);
		await expect(page.locator("#edit-show-date")).toHaveValue("2024-02-29");
		await expect(page.locator("#edit-show-duration")).toHaveValue("1:01:01");
		await page
			.locator(
				`#edit-show-${field.replace("mixcloud_", "").replaceAll("_", "-")}`,
			)
			.fill(value);
		await saveShow(page);
		const expected = {
			...show,
			[field]:
				field === "date"
					? `${value}T00:00:00.000Z`
					: field === "duration"
						? 7201
						: value,
		};
		if (field === "mixcloud_image_large") expected.image = value;
		expect(await loadShow(request, show.id)).toEqual(expected);
		await page.reload();
		await expect(showRow(page, show.id)).toBeVisible();
		await openShowEditor(page, show.id);
		await expect(
			page.locator(
				`#edit-show-${field.replace("mixcloud_", "").replaceAll("_", "-")}`,
			),
		).toHaveValue(value);
	});
}

test("opens from grid and requires both image URLs while retaining drafts", async ({
	page,
	request,
	show,
}) => {
	await page.getByRole("button", { name: "grid", exact: true }).click();
	await page
		.getByRole("button", { name: `Edit ${show.title}`, exact: true })
		.click();
	for (const size of ["small", "large"]) {
		const input = page.locator(`#edit-show-image-${size}`);
		await expect(input).toHaveValue(
			show[
				`mixcloud_image_${size}` as
					| "mixcloud_image_small"
					| "mixcloud_image_large"
			],
		);
		await input.fill("");
		await page.getByRole("button", { name: "Save", exact: true }).click();
		expect(
			await input.evaluate(
				(input: HTMLInputElement) => input.validity.valueMissing,
			),
		).toBe(true);
		expect(await loadShow(request, show.id)).toEqual(show);
		await input.fill(`https://example.test/changed-${size}.jpg`);
	}
	await saveShow(page);
	const saved = await loadShow(request, show.id);
	expect(saved.mixcloud_image_small).toBe(
		"https://example.test/changed-small.jpg",
	);
	expect(saved.mixcloud_image_large).toBe(
		"https://example.test/changed-large.jpg",
	);
	expect(saved.image).toBe(saved.mixcloud_image_large);
});

test("replaces DJ links, persists inverse links, and requires a DJ", async ({
	page,
	request,
	show,
	dj,
}) => {
	const replacement = await createDJ(request, false);
	const form = await openShowEditor(page, show.id);
	await form.getByRole("combobox", { name: "Search DJs" }).focus();
	const original = form.getByRole("button", {
		name: `Remove ${dj.title}`,
		exact: true,
	});
	await expect(original).toBeVisible();
	await form
		.getByRole("combobox", { name: "Search DJs" })
		.fill(replacement.title);
	await form
		.getByRole("option", {
			name: `${replacement.title}`,
			exact: true,
		})
		.click();
	await form
		.getByRole("button", {
			name: `Remove ${dj.title}`,
			exact: true,
		})
		.click();
	await saveShow(page);
	expect((await loadShow(request, show.id)).djs).toEqual([replacement.id]);
	expect((await loadDJ(request, dj.id)).shows).not.toContain(show.id);
	expect((await loadDJ(request, replacement.id)).shows).toContain(show.id);
	await page.reload();
	const reopened = await openShowEditor(page, show.id);
	await reopened.locator("#edit-show-tags").focus();
	await expect(
		reopened.getByRole("button", {
			name: `Remove ${replacement.title}`,
			exact: true,
		}),
	).toBeVisible();
	await reopened
		.getByRole("button", {
			name: `Remove ${replacement.title}`,
			exact: true,
		})
		.click();
	await reopened.getByRole("button", { name: "Save", exact: true }).click();
	await expect(reopened.getByRole("alert")).toContainText(
		"Select at least one DJ",
	);
	expect((await loadShow(request, show.id)).djs).toEqual([replacement.id]);
});

test("adds existing and focused draft tags, removes tags, and clears all assignments", async ({
	page,
	request,
	show,
}) => {
	const existing = `Existing ${randomUUID()}`;
	const response = await request.post("/api/admin/create-tag", {
		data: { title: existing, color: "#123456" },
	});
	expect(response.status()).toBe(201);
	const existingTag = await response.json();
	const form = await openShowEditor(page, show.id);
	await expect(
		form.getByRole("button", { name: `Remove ${show.title}`, exact: true }),
	).toBeVisible();
	await page.locator("#edit-show-tags").fill(existing);
	await form.getByRole("option", { name: existing, exact: true }).click();
	const draft = `Draft ${randomUUID()}`;
	await page.locator("#edit-show-tags").fill(draft);
	await saveShow(page);
	const saved = await loadShow(request, show.id);
	expect(saved.tags).toHaveLength(3);
	expect(saved.tags).toContain(existingTag.id);
	await page.reload();
	const reopened = await openShowEditor(page, show.id);
	await reopened.locator("#edit-show-tags").focus();
	await reopened
		.getByRole("button", { name: `Remove ${show.title}`, exact: true })
		.click();
	await reopened
		.getByRole("button", { name: `Remove ${existing}`, exact: true })
		.click();
	await reopened
		.getByRole("button", { name: `Remove ${draft}`, exact: true })
		.click();
	await saveShow(page);
	expect((await loadShow(request, show.id)).tags).toEqual([]);
});

for (const [field, value] of [
	["title", ""],
	["title", " "],
	["duration", "0"],
	["duration", "1.5"],
	["duration", "596523:14:08"],
	["duration", "1:60"],
	["duration", "0:00"],
	["date", ""],
	["url", "relative"],
	["image-small", "relative"],
	["image-large", "relative"],
	["image-small", ""],
	["image-large", ""],
] as const) {
	test(`rejects invalid ${field}: ${JSON.stringify(value)}`, async ({
		page,
		request,
		show,
	}) => {
		const form = await openShowEditor(page, show.id);
		await page
			.locator(
				`#edit-show-${field.replace("mixcloud_", "").replaceAll("_", "-")}`,
			)
			.fill(value);
		await form.getByRole("button", { name: "Save", exact: true }).click();
		await expect(form).toBeVisible();
		expect(await loadShow(request, show.id)).toEqual(show);
	});
}

test("discard paths preserve drafts and focus, reversion closes cleanly, and reopening resets", async ({
	page,
	request,
	show,
}) => {
	let form = await openShowEditor(page, show.id);
	for (const dismiss of ["Cancel", "Close", "Escape", "backdrop"]) {
		await page.locator("#edit-show-title").fill("Unsaved");
		if (dismiss === "Escape")
			await page.locator("#edit-show-title").press("Escape");
		else if (dismiss === "backdrop")
			await page
				.getByRole("button", { name: "Cancel form", exact: true })
				.click({ position: { x: 2, y: 2 } });
		else await form.getByRole("button", { name: dismiss, exact: true }).click();
		const confirmation = page.getByRole("alertdialog");
		await expect(
			confirmation.getByRole("button", { name: "Keep editing" }),
		).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(page.locator("#edit-show-title")).toHaveValue("Unsaved");
	}
	await page.locator("#edit-show-title").fill(show.title);
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(form).toBeHidden();
	form = await openShowEditor(page, show.id);
	await page.locator("#edit-show-tags").fill("Unsaved tag");
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await page
		.getByRole("button", { name: "Discard changes", exact: true })
		.click();
	expect(await loadShow(request, show.id)).toEqual(show);
	form = await openShowEditor(page, show.id);
	await expect(page.locator("#edit-show-title")).toHaveValue(show.title);
	await expect(page.locator("#edit-show-tags")).toHaveValue("");
});

test("failed saves retain values and pending saves block dismissal and duplicate submission", async ({
	page,
	request,
	show,
}) => {
	let release: (() => void) | undefined;
	let calls = 0;
	await page.route("**/api/admin/modify-show", async (route) => {
		calls += 1;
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
	const form = await openShowEditor(page, show.id);
	await page.locator("#edit-show-title").fill("Retained title");
	await form.getByRole("button", { name: "Save", exact: true }).click();
	await expect(form.getByRole("alert")).toContainText(
		"Show could not be saved",
	);
	await expect(page.locator("#edit-show-title")).toHaveValue("Retained title");
	expect(await loadShow(request, show.id)).toEqual(show);
	await form.getByRole("button", { name: "Save", exact: true }).click();
	await expect(
		form.getByRole("button", { name: "Saving…", exact: true }),
	).toBeDisabled();
	await expect(
		form.getByRole("button", { name: "Close", exact: true }),
	).toBeDisabled();
	await page.keyboard.press("Escape");
	await expect(form).toBeVisible();
	expect(calls).toBe(2);
	await expect.poll(() => release !== undefined).toBe(true);
	release?.();
	await expect(form).toBeHidden();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	expect((await loadShow(request, show.id)).title).toBe("Retained title");
});

test("unresolved assigned tags block saving, retry resolves them without resetting edits", async ({
	page,
	show,
}) => {
	await page.route("**/api/admin/tags", async (route) => {
		const response = await route.fetch();
		const tags = await response.json();
		await route.fulfill({
			response,
			json: tags.filter((tag: { id: number }) => !show.tags.includes(tag.id)),
		});
	});
	await page.reload();
	const form = await openShowEditor(page, show.id);
	await expect(
		form.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await page.locator("#edit-show-title").fill("Preserved draft");
	await page.locator("#edit-show-tags").fill("Typed during loading");
	await expect(
		form.getByText("Some assigned tags could not be loaded.", { exact: false }),
	).toBeVisible();
	await page.unroute("**/api/admin/tags");
	await form.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(
		form.getByRole("button", { name: "Save", exact: true }),
	).toBeEnabled();
	await expect(page.locator("#edit-show-title")).toHaveValue("Preserved draft");
	// Blur commits the tag draft before retry; its selection must still be present.
	await expect(
		form.getByRole("button", {
			name: "Remove Typed during loading",
			exact: true,
		}),
	).toBeVisible();
	await expect(
		form.getByRole("button", { name: `Remove ${show.title}`, exact: true }),
	).toBeVisible();
});

for (const width of [1280, 390, 320]) {
	test(`editor fits ${width}px and keeps actions reachable`, async ({
		page,
		show,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		const form = await openShowEditor(page, show.id);
		const duration = form.getByRole("textbox", {
			name: "duration",
			exact: true,
		});
		await expect(duration).toHaveValue("1:01:01");
		await expect(
			form.getByText("1 hour, 1 minute, 1 second", { exact: true }),
		).toBeVisible();
		await duration.fill("");
		await expect(duration).toHaveAttribute("placeholder", "m:ss or h:mm:ss");
		await expect(form.locator("#edit-show-duration-help")).toHaveCount(0);
		await expect(
			form.getByText("m:ss or h:mm:ss", { exact: true }),
		).toHaveCount(0);
		await duration.fill("2:02:02");
		await expect(
			form.getByText("2 hours, 2 minutes, 2 seconds", { exact: true }),
		).toBeVisible();
		await duration.fill("1:01:01");
		await page.evaluate(() => document.fonts.ready);
		await page.screenshot({ path: `/tmp/duration-edit-${width}.png` });
		await form
			.getByRole("button", { name: "Add tracklist", exact: true })
			.click();
		const editor = page.getByRole("dialog", {
			name: "Add tracklist",
			exact: true,
		});
		await expect(
			editor.getByRole("group", { name: /^Tracklist row / }),
		).toHaveCount(0);
		expect(
			await editor.evaluate((node) => node.scrollWidth <= node.clientWidth),
		).toBe(true);
		await expect(
			editor.getByRole("button", { name: "Cancel", exact: true }),
		).toBeInViewport();
		await page.screenshot({ path: `/tmp/tracklist-default-${width}.png` });
		await editor.getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(page.getByRole("alertdialog")).toBeHidden();
		await expect
			.poll(async () =>
				form.evaluate((node) => node.scrollWidth <= node.clientWidth),
			)
			.toBe(true);
		await form
			.getByRole("button", { name: "Save", exact: true })
			.scrollIntoViewIfNeeded();
		await expect(
			form.getByRole("button", { name: "Save", exact: true }),
		).toBeInViewport();
		await form.getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(form).toBeHidden();
	});
}

test("description saves safe HTML, renders in table/grid, reopens and clears", async ({
	page,
	request,
	show,
}) => {
	const text = "First & second\n<script>literal</script>";
	const form = await openShowEditor(page, show.id);
	const input = page.locator("#edit-show-description");
	await expect(input).toHaveValue("");
	await input.fill(text);
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.getByRole("alertdialog")).toBeVisible();
	await page.getByRole("button", { name: "Keep editing", exact: true }).click();
	await saveShow(page);
	expect((await loadShow(request, show.id)).description).toBe(
		"<p>First &amp; second<br />&lt;script&gt;literal&lt;/script&gt;</p>",
	);
	await expect(showRow(page, show.id)).toContainText(
		"<script>literal</script>",
	);
	expect(await showRow(page, show.id).locator("script").count()).toBe(0);
	await page.getByRole("button", { name: "grid", exact: true }).click();
	const card = page.locator("article").filter({
		has: page.getByRole("button", {
			name: `Edit ${show.title}`,
			exact: true,
		}),
	});
	await expect(card).toContainText("<script>literal</script>");
	await card
		.getByRole("button", { name: `Edit ${show.title}`, exact: true })
		.click();
	await expect(input).toHaveValue(text);
	await expect(
		page
			.getByRole("dialog", { name: "Edit Show", exact: true })
			.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await input.fill("Changed");
	await input.fill(text);
	await page
		.getByRole("dialog", { name: "Edit Show", exact: true })
		.getByRole("button", { name: "Cancel", exact: true })
		.click();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	await card
		.getByRole("button", { name: `Edit ${show.title}`, exact: true })
		.click();
	await input.fill("");
	await saveShow(page);
	expect((await loadShow(request, show.id)).description).toBe("");
});

test("upload description reverting clears dirty state", async ({ page }) => {
	await page.route("**/api/admin/mixcloud/status", (route) =>
		route.fulfill({
			json: {
				configured: true,
				connected: true,
				account: { key: "/test/", displayName: "Test" },
			},
		}),
	);
	await page.getByRole("button", { name: "+ show", exact: true }).click();
	const description = page.getByRole("textbox", {
		name: "description",
		exact: true,
	});
	await description.fill("A draft\nSecond line");
	await expect(description).toHaveValue("A draft\nSecond line");
	await description.fill("");
	await page
		.getByRole("dialog", { name: "Upload Show", exact: true })
		.getByRole("button", { name: "Cancel", exact: true })
		.click();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	await expect(page.getByRole("dialog")).toBeHidden();
});

test("opens Mixcloud review over the editor and merges the saved review into the draft", async ({
	page,
	request,
	show,
	dj,
}) => {
	await page.route("**/api/admin/shows/refresh-mixcloud", (route) =>
		route.fulfill({
			json: {
				status: "linked",
				dataChanged: true,
				importId: 987,
				alias: "Mixcloud alias",
				tags: [],
			},
		}),
	);
	await page.route("**/api/admin/mixcloud-imports?id=987", (route) =>
		route.fulfill({
			json: [
				{
					id: 987,
					show_id: show.id,
					show_name: show.title,
					key: "/odr/test/",
					name: "Mixcloud alias",
					date_source: "title",
					derived_date: show.date,
					duration: show.duration,
					url: show.url,
					image_small: show.mixcloud_image_small,
					image_large: show.mixcloud_image_large,
					decoded_djs: [dj.title],
					remote_description: "Remote description",
					remote_tracklist: [{ chapter: "Intro", start_time: 0 }],
					data_changed: true,
					excluded_from_import: false,
					djs: [],
					dj_names: [],
					tags: [],
				},
			],
		}),
	);

	await page.route("**/api/admin/mixcloud-imports/review", async (route) => {
		const { show: reviewed } = route.request().postDataJSON();
		const response = await request.post("/api/admin/modify-show", {
			data: { ...reviewed, id: show.id },
		});
		expect(response.ok(), await response.text()).toBe(true);
		await route.fulfill({ json: { id: 987, show: await response.json() } });
	});

	await openShowEditor(page, show.id);
	const title = page.locator("#edit-show-title");
	await title.fill("Unsaved title");
	await page.getByRole("button", { name: "Review Mixcloud changes" }).click();
	const review = page.getByRole("dialog", { name: "Review changed data" });
	await expect(
		review.getByRole("textbox", { name: "title", exact: true }),
	).toHaveValue(show.title);
	await expect(
		review.getByText("Mixcloud alias", { exact: true }),
	).toBeVisible();
	await review.getByRole("button", { name: "Mixcloud data details" }).click();
	await expect(
		review.getByText("Remote description", { exact: true }),
	).toBeVisible();
	await expect(review.getByText(/Intro/)).toBeVisible();
	await review.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(title).toHaveValue("Unsaved title");
	await expect(
		page.getByRole("button", { name: "Review Mixcloud changes" }),
	).toBeFocused();

	await title.fill(show.title);
	const description = page.locator("#edit-show-description");
	await description.fill("Unsaved description");
	const duration = page.locator("#edit-show-duration");
	await duration.fill("2:00:00");
	await page.getByRole("button", { name: "Review Mixcloud changes" }).click();
	await review.getByRole("button", { name: "Use Mixcloud title" }).click();
	await review
		.getByRole("button", { name: "Save changes", exact: true })
		.click();
	await expect(review).toBeHidden();
	await expect(title).toBeFocused();
	await expect(title).toHaveValue("Mixcloud alias");
	await expect(description).toHaveValue("Unsaved description");
	await expect(duration).toHaveValue("2:00:00");

	await page.getByRole("button", { name: "Save", exact: true }).click();
	const preview = page.getByRole("dialog", {
		name: "Preview Mixcloud changes",
	});
	await expect(preview.getByRole("heading", { name: "Tags" })).toHaveCount(0);
	await preview
		.getByRole("checkbox", { name: "Don't post changes to mixcloud" })
		.check();
	await preview.getByRole("button", { name: "Save", exact: true }).click();
	await expect(preview).toBeHidden();
	expect(await loadShow(request, show.id)).toMatchObject({
		title: "Mixcloud alias",
		description: "<p>Unsaved description</p>",
		duration: 7200,
		tags: [],
	});
});

test("previews a description edit, restores the draft, and saves archive only", async ({
	page,
	request,
	show,
}) => {
	let reads = 0;
	let outbound = 0;
	await page.route("**/api/admin/shows/confirm-mixcloud-edit", (route) => {
		outbound += 1;
		return route.abort();
	});
	await page.route("**/api/admin/shows/refresh-mixcloud", (route) => {
		reads += 1;
		return route.fulfill({
			json: {
				status: "linked",
				dataChanged: false,
				importId: 987,
				alias: "Mixcloud alias",
				tags: ["Remote tag"],
			},
		});
	});
	await openShowEditor(page, show.id);
	const description = page.locator("#edit-show-description");
	await description.fill("New description");
	await page.getByRole("button", { name: "Save", exact: true }).click();
	const preview = page.getByRole("dialog", {
		name: "Preview Mixcloud changes",
	});
	await expect(
		preview.getByText("Current mixcloud title", { exact: true }),
	).toBeVisible();
	await expect(
		preview.getByText("Mixcloud alias", { exact: true }),
	).toBeVisible();
	await expect(
		preview.getByRole("textbox", { name: "New mixcloud title" }),
	).toHaveValue(new RegExp(show.title));
	await expect(
		preview.getByText("New description", { exact: true }),
	).toBeVisible();
	await expect(
		preview.getByText("Current Mixcloud value unavailable.", { exact: true }),
	).toBeVisible();
	await expect(preview.getByRole("heading", { name: "Tags" })).toHaveCount(0);
	await expect(preview.getByRole("heading", { name: "Tracklist" })).toHaveCount(
		0,
	);
	expect(await loadShow(request, show.id)).toEqual(show);

	await preview.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(description).toHaveValue("New description");
	await expect(
		page.getByRole("button", { name: "Save", exact: true }),
	).toBeFocused();
	await page.locator("#edit-show-title").fill("Archive title");
	await page.getByRole("button", { name: "Save", exact: true }).click();
	await expect(
		preview.getByRole("textbox", { name: "New mixcloud title" }),
	).toHaveValue(/Archive title/);
	await preview
		.getByRole("textbox", { name: "New mixcloud title" })
		.fill("Different alias");
	const skipMixcloud = preview.getByRole("checkbox", {
		name: "Don't post changes to mixcloud",
	});
	await expect(skipMixcloud).not.toBeChecked();
	await skipMixcloud.check();
	await preview.getByRole("button", { name: "Save", exact: true }).click();
	await expect(preview).toHaveCount(0);
	expect(await loadShow(request, show.id)).toMatchObject({
		title: "Archive title",
		description: "<p>New description</p>",
	});
	expect(reads).toBe(1);
	expect(outbound).toBe(0);
});

test("previews complete tag and tracklist replacements", async ({
	page,
	show,
}) => {
	await page.route("**/api/admin/shows/refresh-mixcloud", (route) =>
		route.fulfill({
			json: {
				status: "linked",
				dataChanged: false,
				importId: 987,
				alias: "Mixcloud alias",
				tags: [show.title],
				tracklist: [],
			},
		}),
	);
	const form = await openShowEditor(page, show.id);
	await page.locator("#edit-show-tags").fill("New tag");
	await form
		.getByRole("button", { name: "Add tracklist", exact: true })
		.click();
	const editor = page.getByRole("dialog", { name: "Add tracklist" });
	await editor.getByRole("button", { name: "Manual", exact: true }).click();
	const first = editor.getByRole("group", { name: "Tracklist row 1" });
	await first.getByLabel("type", { exact: true }).selectOption("chapter");
	await first.getByLabel("chapter", { exact: true }).fill("Intro");
	await first.getByLabel("timestamp").fill("0:00");
	await editor
		.getByRole("button", { name: "+ Add track", exact: true })
		.click();
	const second = editor.getByRole("group", { name: "Tracklist row 2" });
	await second.getByLabel("artist", { exact: true }).fill("Artist");
	await second.getByLabel("song", { exact: true }).fill("Song");
	await editor.getByRole("button", { name: "Save", exact: true }).click();
	await form.getByRole("button", { name: "Save", exact: true }).click();

	const preview = page.getByRole("dialog", {
		name: "Preview Mixcloud changes",
	});
	await expect(preview.getByRole("region", { name: "Tags" })).toContainText(
		show.title,
	);
	await expect(preview.getByRole("region", { name: "Tags" })).toContainText(
		"New tag",
	);
	const rows = preview
		.getByRole("table", { name: "Tracklist" })
		.getByRole("row");
	await expect(rows).toHaveCount(2);
	await expect(rows.nth(0)).toContainText(/Intro.*0:00/);
	await expect(rows.nth(1)).toContainText(/Song.*Artist/);
});

test("reconfirms changed Mixcloud values and hides Retry when readback is unconfirmed", async ({
	page,
	show,
}) => {
	await page.route("**/api/admin/shows/refresh-mixcloud", (route) =>
		route.fulfill({
			json: {
				status: "linked",
				importId: 987,
				dataChanged: false,
				alias: "Opening alias",
				tags: [],
			},
		}),
	);
	const attempts: unknown[] = [];
	await page.route("**/api/admin/shows/confirm-mixcloud-edit", (route) => {
		attempts.push(route.request().postDataJSON());
		return route.fulfill({
			json:
				attempts.length === 1
					? {
							status: "conflict",
							current: { title: "New remote alias", tags: [] },
							fields: ["title"],
						}
					: {
							status: "saved",
							mixcloud: {
								status: "failed",
								url: "https://www.mixcloud.com/odr/show/",
								retryToken: "signed-retry-token",
							},
						},
		});
	});
	const retries: unknown[] = [];
	await page.route("**/api/admin/shows/retry-mixcloud-edit", (route) => {
		retries.push(route.request().postDataJSON());
		return route.fulfill({
			json:
				retries.length === 2
					? {
							status: "unconfirmed",
							fields: [
								{
									field: "title",
									confirmed: false,
									expected: "Requested alias",
									actual: "New remote alias",
								},
							],
						}
					: { status: retries.length === 3 ? "confirmed" : "unconfirmed" },
		});
	});

	await openShowEditor(page, show.id);
	await page.locator("#edit-show-title").fill("New archive title");
	await page.getByRole("button", { name: "Save", exact: true }).click();
	const preview = page.getByRole("dialog", {
		name: "Preview Mixcloud changes",
	});
	await expect(
		preview.getByRole("textbox", { name: "New mixcloud title" }),
	).toHaveValue(/New archive title/);
	await expect(
		preview.getByRole("checkbox", { name: "Don't post changes to mixcloud" }),
	).not.toBeChecked();
	await preview
		.getByRole("textbox", { name: "New mixcloud title" })
		.fill("Requested alias");
	const confirm = preview.getByRole("button", {
		name: "Save",
		exact: true,
	});
	await confirm.click();
	await expect(preview.getByRole("alert")).toContainText("Mixcloud changed");
	await expect(
		preview.getByText("New remote alias", { exact: true }),
	).toBeVisible();
	await expect(
		preview.getByRole("textbox", { name: "New mixcloud title" }),
	).toHaveValue("Requested alias");
	await confirm.click();
	const result = page.getByRole("dialog", { name: "Archive saved" });
	await expect(result.getByRole("status")).toContainText(
		"Couldn’t save changes to Mixcloud.",
	);
	await expect(
		result.getByRole("link", { name: "Open show on Mixcloud" }),
	).toHaveAttribute("href", "https://www.mixcloud.com/odr/show/");
	expect(attempts).toMatchObject([
		{
			draft: { title: "New archive title" },
			observed: { title: "Opening alias" },
			changes: { title: "Requested alias" },
		},
		{
			draft: { title: "New archive title" },
			observed: { title: "New remote alias" },
			changes: { title: "Requested alias" },
		},
	]);
	const retry = result.getByRole("button", { name: "Retry", exact: true });
	await retry.click();
	await expect(result.getByRole("status")).toContainText(
		"The Mixcloud changes haven’t been confirmed yet.",
	);
	await expect(retry).toHaveCount(0);
	await expect(
		result.getByRole("link", { name: "Open show on Mixcloud" }),
	).toBeVisible();
	const check = result.getByRole("button", { name: "Check Mixcloud again" });
	await check.click();
	await expect(result.getByText("Expected: Requested alias")).toBeVisible();
	await expect(
		result.getByText("Mixcloud returned: New remote alias"),
	).toBeVisible();
	await check.click();
	await expect(result.getByRole("status")).toHaveText(
		"Mixcloud changes confirmed.",
	);
	expect(retries).toEqual([
		{ token: "signed-retry-token" },
		{ token: "signed-retry-token", checkOnly: true },
		{ token: "signed-retry-token", checkOnly: true },
	]);
	expect(attempts).toHaveLength(2);
});

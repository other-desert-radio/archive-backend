import { expect } from "@playwright/test";
import { test } from "./auth-fixtures.js";

// Upload controls require an established provider connection.
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() =>
		localStorage.setItem(
			"odr-admin-user-preferences",
			JSON.stringify({ djsViewMode: "table", showsViewMode: "table" }),
		),
	);
	await page.route("**/api/admin/mixcloud/status", (route) =>
		route.fulfill({
			json: {
				configured: true,
				connected: true,
				account: { key: "/test/", displayName: "Test" },
			},
		}),
	);
});

const baseURL = process.env.E2E_BASE_URL ?? "http://api:3000";
test.use({
	baseURL,
});

// Keep interaction-only tests independent of archive data and persistence fixtures.
test.beforeEach(async ({ page }) => {
	await page.route("**/api/admin/djs", (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify([
				{
					id: 1,
					title: "Modal test DJ",
					alt_title: "Hidden Alias",
					bio: "Original bio",
					createdAt: "2026-09-29T00:00:00Z",
					tags: [],
					directTags: [],
					shows: [],
					image_large:
						"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Crect width='64' height='64' fill='blue'/%3E%3C/svg%3E",
				},
			]),
		}),
	);
});

test("unchanged modal submits are disabled and ignore hover until edited", async ({
	page,
}) => {
	await page.goto("/#djs");
	for (const width of [1280, 390, 320]) {
		await page.setViewportSize({ width, height: 900 });
		await page.getByRole("button", { name: "+ DJ", exact: true }).click();
		const form = page.getByRole("dialog", { name: "Onboard DJ" });
		const submit = form.locator('button[type="submit"]');
		const title = page.locator("#onboard-dj-title-input");
		await expect(submit).toBeDisabled();
		await expect(submit).toHaveCSS("color", "rgb(153, 153, 153)");
		await expect(submit).toHaveCSS("border-color", "rgb(204, 204, 204)");
		await expect(submit).toHaveCSS("background-color", "rgb(255, 255, 255)");
		await expect(submit).toHaveCSS("pointer-events", "none");
		await submit.scrollIntoViewIfNeeded();
		const bounds = await submit.boundingBox();
		if (!bounds) throw new Error("Submit button is not visible");
		await page.mouse.move(
			bounds.x + bounds.width / 2,
			bounds.y + bounds.height / 2,
		);
		await expect(submit).toHaveCSS("transform", "none");
		await expect(submit).toHaveCSS("box-shadow", "none");
		await title.fill("Draft");
		await expect(submit).toBeEnabled();
		await expect(submit).toHaveCSS("opacity", "1");
		await title.fill("");
		await expect(submit).toBeDisabled();
		await form.getByRole("button", { name: "Cancel", exact: true }).click();
	}
});

test("all dismissal paths protect drafts and confirmation preserves focus", async ({
	page,
}) => {
	await page.goto("/#djs");
	await page.getByRole("button", { name: "+ DJ", exact: true }).click();
	const form = page.getByRole("dialog", { name: "Onboard DJ" });
	const title = page.locator("#onboard-dj-title-input");
	await title.fill("Draft");
	for (const path of ["cancel", "close", "escape", "backdrop"]) {
		if (path === "cancel")
			await form.getByRole("button", { name: "Cancel", exact: true }).click();
		if (path === "close")
			await form.getByRole("button", { name: "Close", exact: true }).click();
		if (path === "escape") await title.press("Escape");
		if (path === "backdrop")
			await page
				.locator("div")
				.filter({ has: form })
				.last()
				.click({ position: { x: 2, y: 2 } });
		const confirmation = page.getByRole("alertdialog");
		await expect(confirmation).toBeVisible();
		await expect(
			confirmation.getByRole("button", { name: "Keep editing" }),
		).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await expect(
			confirmation.getByRole("button", { name: "Discard changes" }),
		).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(confirmation).toBeHidden();
		await expect(title).toHaveValue("Draft");
	}
	await title.fill("");
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(form).toBeHidden();
	await page.getByRole("button", { name: "+ DJ", exact: true }).click();
	await page
		.getByRole("combobox", { name: "tags", exact: true })
		.fill("uncommitted");
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.getByRole("button", { name: "Discard changes" }).click();
	await expect(form).toBeHidden();
});

for (const width of [1280, 390, 320]) {
	test(`Escape from open tag and DJ dropdowns follows Close at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.route("**/api/admin/tags", (route) =>
			route.fulfill({ json: [{ id: 1, title: "Test tag", color: "#abcdef" }] }),
		);
		for (const resource of ["djs", "shows"]) {
			await page.goto(`/#${resource}`);
			const add = page.getByRole("button", {
				name: resource === "djs" ? "+ DJ" : "+ show",
				exact: true,
			});
			for (const label of resource === "djs"
				? ["tags"]
				: ["tags", "Search DJs"]) {
				await add.click();
				const form = page.getByRole("dialog", {
					name: resource === "djs" ? "Onboard DJ" : "Upload Show",
					exact: true,
				});
				const input = form.getByRole("combobox", { name: label, exact: true });
				await input.focus();
				await expect(form.getByRole("listbox")).toBeVisible();
				await input.press("Escape");
				await expect(form).toBeHidden();
				await expect(page.getByRole("alertdialog")).toBeHidden();
				await add.click();
				await form
					.getByRole("textbox", { name: "title", exact: true })
					.fill("Retained draft");
				await input.focus();
				await expect(form.getByRole("listbox")).toBeVisible();
				await input.press("Escape");
				const confirmation = page.getByRole("alertdialog");
				await expect(confirmation).toBeVisible();
				await confirmation
					.getByRole("button", { name: "Keep editing" })
					.press("Escape");
				await expect(confirmation).toBeHidden();
				await expect(
					form.getByRole("textbox", { name: "title", exact: true }),
				).toHaveValue("Retained draft");
				await input.focus();
				await input.press("Escape");
				await confirmation
					.getByRole("button", { name: "Discard changes" })
					.click();
				await expect(form).toBeHidden();
			}
		}
	});
}

test("Show selections retain unsaved changes", async ({ page }) => {
	await page.goto("/#shows");
	await page.getByRole("button", { name: "+ show", exact: true }).click();
	const form = page.getByRole("dialog", { name: "Upload Show" });
	await form.getByRole("combobox", { name: "Search DJs" }).focus();
	const option = form.getByRole("option").first();
	const djName = await option.innerText();
	await option.click();
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.getByRole("button", { name: "Keep editing" }).click();
	await form.getByRole("combobox", { name: "Search DJs" }).focus();
	await expect(
		form.getByRole("button", { name: `Remove ${djName}`, exact: true }),
	).toBeVisible();
	await form
		.getByRole("button", { name: `Remove ${djName}`, exact: true })
		.click();
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(form).toBeHidden();
});

test("edit image undo and crop layering protect the parent form", async ({
	page,
}) => {
	await page.goto("/#djs");
	await page.getByRole("button", { name: "Edit", exact: true }).first().click();
	const form = page.getByRole("dialog", { name: "Edit DJ" });
	const remove = form.getByRole("button", { name: "Remove", exact: true });
	if (await remove.count()) {
		await remove.click();
		await form.getByRole("button", { name: "Cancel", exact: true }).click();
		await page.getByRole("button", { name: "Keep editing" }).click();
		await form.getByRole("button", { name: "Undo", exact: true }).click();
		await form.getByRole("button", { name: "Replace", exact: true }).click();
	}
	const sharp = (await import("sharp")).default;
	const buffer = await sharp({
		create: { width: 64, height: 64, channels: 4, background: "blue" },
	})
		.png()
		.toBuffer();
	await page
		.locator("#edit-dj-image-input")
		.setInputFiles({ name: "crop.png", mimeType: "image/png", buffer });
	const crop = page.getByRole("dialog", { name: "Crop image" });
	await expect(crop).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(crop).toBeHidden();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	await expect(form).toBeVisible();
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(form).toBeHidden();
});

test("submission blocks dismissal and successful save bypasses confirmation", async ({
	page,
}) => {
	let finish: (() => void) | undefined;
	await page.route("**/api/admin/modify-dj", async (route) => {
		await new Promise<void>((resolve) => {
			finish = resolve;
		});
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ id: 1 }),
		});
	});
	await page.goto("/#djs");
	await page.getByRole("button", { name: "Edit", exact: true }).first().click();
	const form = page.getByRole("dialog", { name: "Edit DJ" });
	await page.locator("#edit-dj-title-input").fill("Changed draft");
	await form.getByRole("button", { name: "Save", exact: true }).click();
	await expect(
		form.getByRole("button", { name: "Cancel", exact: true }),
	).toBeDisabled();
	await page.keyboard.press("Escape");
	await page
		.locator("div")
		.filter({ has: form })
		.last()
		.click({ position: { x: 2, y: 2 } });
	await expect(form).toBeVisible();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	await expect.poll(() => typeof finish).toBe("function");
	finish?.();
	await expect(form).toBeHidden();
	await expect(page.getByRole("alertdialog")).toBeHidden();
});

test("shared tag loading supports retry and reloads when either DJ form opens", async ({
	page,
}) => {
	await page.goto("/#djs");
	await expect(
		page.getByRole("button", { name: "+ DJ", exact: true }),
	).toBeVisible();
	let requests = 0;
	await page.route("**/api/admin/tags", async (route) => {
		requests += 1;
		await route.fulfill({
			status: requests === 1 ? 500 : 200,
			contentType: "application/json",
			body:
				requests === 1
					? "{}"
					: JSON.stringify([
							{ id: 987, title: "Regression tag", color: "#abcdef" },
						]),
		});
	});
	await page.getByRole("button", { name: "+ DJ", exact: true }).click();
	await expect(
		page.getByText("Existing tags could not be loaded."),
	).toBeVisible();
	await page.getByRole("button", { name: /retry/i }).click();
	await page
		.getByRole("combobox", { name: "tags", exact: true })
		.fill("Regression");
	await expect(
		page.getByRole("option", { name: /Regression tag/ }),
	).toBeVisible();
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.getByRole("button", { name: "Discard changes" }).click();
	await page.getByRole("button", { name: "Edit", exact: true }).first().click();
	await expect(page.getByRole("dialog", { name: "Edit DJ" })).toBeFocused();
	await expect.poll(() => requests).toBe(3);
	await page
		.getByRole("combobox", { name: "tags", exact: true })
		.fill("Regression");
	await expect(
		page.getByRole("option", { name: /Regression tag/ }),
	).toBeVisible();
});

test("Show and DJ forms share tag suggestions and compact helper spacing", async ({
	page,
}) => {
	for (const resource of ["djs", "shows"]) {
		await page.goto(`/#${resource}`);
		const add = page.getByRole("button", {
			name: resource === "djs" ? "+ DJ" : "+ show",
			exact: true,
		});
		await expect(add).toBeVisible();
		await page.route("**/api/admin/tags", (route) =>
			route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([
					{ id: 987, title: "Regression tag", color: "#abcdef" },
				]),
			}),
		);
		await add.click();
		const form = page.getByRole("dialog", {
			name: resource === "djs" ? "Onboard DJ" : "Upload Show",
		});
		if (resource === "djs") await expect(form).toBeFocused();
		await expect(
			form.getByText(
				"Type to search. Press Tab to accept the gray completion.",
			),
		).toHaveCount(0);
		const input = form.getByRole("combobox", { name: "tags", exact: true });
		await input.fill("Regression");
		const alignment = await input.evaluate((element) => {
			const preview = element.parentElement?.querySelector(
				'[class*="preview"] > span',
			);
			const suffix = preview?.querySelector("span");
			if (!preview?.firstChild || !suffix?.firstChild) return undefined;
			const typedRange = document.createRange();
			typedRange.selectNodeContents(preview.firstChild);
			const suffixRange = document.createRange();
			suffixRange.selectNodeContents(suffix.firstChild);
			const typed = typedRange.getBoundingClientRect();
			const completion = suffixRange.getBoundingClientRect();
			return {
				vertical: Math.abs(typed.top - completion.top),
				horizontal: Math.abs(typed.right - completion.left),
			};
		});
		expect(alignment).toEqual({ vertical: 0, horizontal: 0 });
		await page.getByRole("option", { name: "Regression tag" }).click();
		await expect(
			form.getByRole("button", { name: "Remove Regression tag" }),
		).toBeVisible();
		await input.fill("New regression tag");
		await input.press("Enter");
		await expect(
			form.getByText(
				"The tag “New regression tag” does not exist elsewhere. It will be created after submit.",
				{ exact: true },
			),
		).toBeVisible();
		const gap = await input.evaluate((element) => {
			const box = element.closest('[class*="box"]');
			const helper = element.closest('[class*="control"]')?.querySelector("p");
			return box && helper
				? helper.getBoundingClientRect().top -
						box.getBoundingClientRect().bottom
				: -1;
		});
		expect(gap).toBe(8);
		await form.getByRole("button", { name: "Cancel", exact: true }).click();
		await page.getByRole("button", { name: "Discard changes" }).click();
		await page.unroute("**/api/admin/tags");
	}
});

test("Show duration accepts clock input and sends seconds", async ({
	page,
}) => {
	let payload:
		| {
				duration: number;
				tags: string[];
				mixcloud_image_small: string;
				mixcloud_image_large: string;
		  }
		| undefined;
	await page.route("**/api/admin/modify-show", async (route) => {
		payload = route.request().postDataJSON();
		await route.fulfill({
			status: 400,
			contentType: "application/json",
			body: JSON.stringify({ error: "Mock submission rejected" }),
		});
	});
	await page.route("**/api/admin/shows", (route) =>
		route.fulfill({
			json: [
				{
					id: 1,
					title: "Duration test",
					date: "2026-09-29",
					createdAt: "2026-09-29Z",
					duration: 60,
					url: "https://example.com/show",
					image: "https://example.com/large.jpg",
					mixcloud_image_small: "https://example.com/small.jpg",
					mixcloud_image_large: "https://example.com/large.jpg",
					djs: [1],
					tags: [],
					tracklist: [],
				},
			],
		}),
	);
	await page.goto("/#shows");
	await page.getByRole("button", { name: "Edit", exact: true }).first().click();
	const form = page.getByRole("dialog", { name: "Edit Show" });
	await expect(form).toBeVisible();
	const duration = form.getByRole("textbox", { name: "duration", exact: true });
	await expect(duration).toHaveValue("1:00");
	await expect(duration).toHaveAttribute("placeholder", "m:ss or h:mm:ss");
	await page.locator("#edit-show-title").fill("Duration test");
	await page.locator("#edit-show-date").fill("2026-09-29");
	await page.locator("#edit-show-url").fill("https://example.com/show");
	await page
		.locator("#edit-show-image-small")
		.fill("https://example.com/small.jpg");
	await page
		.locator("#edit-show-image-large")
		.fill("https://example.com/large.jpg");
	for (const value of ["", "0:00", "-1", "1.5", "1:60", "596523:14:08"]) {
		await duration.fill(value);
		await form.getByRole("button", { name: "Save", exact: true }).click();
		await expect(form).toBeVisible();
		expect(payload).toBeUndefined();
	}
	await duration.fill("1:02:03");
	await page.locator("#edit-show-tags").fill("new-duration-tag");
	await form.getByRole("button", { name: "Save", exact: true }).click();
	await expect.poll(() => payload?.duration).toBe(3723);
	expect(payload?.tags).toContain("new-duration-tag");
	expect(payload?.mixcloud_image_small).toBe("https://example.com/small.jpg");
	expect(payload?.mixcloud_image_large).toBe("https://example.com/large.jpg");
	await expect(form.getByRole("alert")).toBeVisible();
	await expect(duration).toHaveValue("1:02:03");
	await form.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.getByRole("alertdialog")).toBeVisible();
});

test("Show DJ picker matches alternate titles but keeps main labels and completion", async ({
	page,
}) => {
	await page.goto("/#shows");
	await page.getByRole("button", { name: "+ show", exact: true }).click();
	const form = page.getByRole("dialog", { name: "Upload Show" });
	const input = form.getByRole("combobox", { name: "Search DJs" });
	await input.fill("HIDDEN ALIAS");
	await expect(
		form.getByRole("option", { name: "Modal test DJ", exact: true }),
	).toBeVisible();
	await expect(form.getByRole("listbox")).not.toContainText("Hidden Alias");
	await input.press("Enter");
	await expect(
		form.getByRole("button", { name: "Remove Modal test DJ", exact: true }),
	).toBeVisible();
	await input.click();
	await expect(
		form.getByRole("option", { name: "Modal test DJ", exact: true }),
	).toHaveCount(0);
	await form
		.getByRole("button", { name: "Remove Modal test DJ", exact: true })
		.click();
	await input.fill("Modal");
	await input.press("Tab");
	await expect(
		form.getByRole("button", { name: "Remove Modal test DJ", exact: true }),
	).toBeVisible();
});

for (const width of [1280, 390, 320]) {
	test(`DJ generator manual selection and automatic save at ${width}px`, async ({
		page,
	}) => {
		const p5Requests: string[] = [];
		page.on("request", (request) => {
			if (request.url().includes("/assets/p5-")) p5Requests.push(request.url());
		});
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/#djs");
		expect(p5Requests).toHaveLength(0);
		await page.getByRole("button", { name: "+ DJ", exact: true }).click();
		const form = page.getByRole("dialog", { name: "Onboard DJ", exact: true });
		await form.getByLabel("title", { exact: true }).fill("Generated DJ");
		await form
			.getByRole("button", { name: "generate image", exact: true })
			.click();
		const generator = page.getByRole("dialog", {
			name: "Generate DJ image",
			exact: true,
		});
		await expect(
			generator.getByRole("button", { name: "Save", exact: true }),
		).toBeEnabled();
		expect(
			await generator
				.locator("canvas")
				.evaluate((canvas: HTMLCanvasElement) => {
					const ctx = canvas.getContext("2d");
					if (!ctx) throw new Error("Canvas is unavailable");
					return {
						width: canvas.width,
						height: canvas.height,
						centerAlpha: ctx.getImageData(200, 200, 1, 1).data[3],
						cornerAlpha: ctx.getImageData(0, 0, 1, 1).data[3],
					};
				}),
		).toEqual({
			width: 400,
			height: 400,
			centerAlpha: 255,
			cornerAlpha: 255,
		});
		expect(p5Requests.length).toBeGreaterThan(0);
		await expect(generator.getByRole("alert")).toHaveCount(0);
		await generator.locator("canvas").evaluate((canvas) => {
			canvas.dataset.previous = "true";
		});
		const regenerate = generator.getByRole("button", {
			name: "Regenerate",
			exact: true,
		});
		await expect(regenerate).toHaveCSS("border-radius", "0px");
		const regenerateBounds = await regenerate.boundingBox();
		const canvasBounds = await generator.locator("canvas").boundingBox();
		const fieldBounds = await generator.locator("fieldset").boundingBox();
		if (!regenerateBounds || !canvasBounds || !fieldBounds)
			throw new Error("Generator controls are missing");
		expect(regenerateBounds.y).toBeGreaterThanOrEqual(
			canvasBounds.y + canvasBounds.height,
		);
		expect(regenerateBounds.x).toBe(fieldBounds.x);
		await regenerate.click();
		await expect(generator.locator("canvas")).toHaveCount(1);
		await expect(generator.locator("canvas")).not.toHaveAttribute(
			"data-previous",
		);
		await expect(
			generator.getByRole("button", { name: "Save", exact: true }),
		).toBeEnabled();
		await expect(generator.getByRole("alert")).toHaveCount(0);
		await page.screenshot({ path: `/tmp/dj-generator-${width}.png` });
		await page.keyboard.press("Escape");
		await expect(generator).toBeHidden();
		await expect(form.getByLabel("title", { exact: true })).toHaveValue(
			"Generated DJ",
		);
		await form.locator('button[type="submit"]').click();
		await expect(generator).toBeVisible();
		await generator
			.getByRole("button", { name: "Cancel", exact: true })
			.click();
		await form
			.getByRole("button", { name: "generate image", exact: true })
			.click();
		await generator.getByRole("button", { name: "Save", exact: true }).click();
		await expect(generator).toBeHidden();
		await expect(
			form.getByRole("img", { name: "Selected preview" }),
		).toBeVisible();
		await expect(form).toBeVisible();
	});
}

test("DJ generator retries failed automatic saves without losing the draft", async ({
	page,
}) => {
	let calls = 0;
	await page.route("**/api/admin/create-dj", async (route) => {
		calls++;
		expect(
			route
				.request()
				.postDataBuffer()
				?.includes(Buffer.from("generated-dj.webp")),
		).toBeTruthy();
		await route.fulfill(
			calls === 1
				? { status: 500, json: { error: "Try again" } }
				: {
						status: 201,
						json: { id: 500, title: "Generated DJ", tags: [], shows: [] },
					},
		);
	});
	await page.goto("/#djs");
	await page.getByRole("button", { name: "+ DJ", exact: true }).click();
	const form = page.getByRole("dialog", { name: "Onboard DJ", exact: true });
	await form.getByLabel("title", { exact: true }).fill("Generated DJ");
	await form.locator('button[type="submit"]').click();
	const generator = page.getByRole("dialog", {
		name: "Generate DJ image",
		exact: true,
	});
	await generator.getByRole("button", { name: "Save", exact: true }).click();
	await expect(generator.getByRole("alert")).toBeVisible();
	await generator.getByRole("button", { name: "Save", exact: true }).click();
	await expect(generator).toBeHidden();
	await expect(form).toBeHidden();
	expect(calls).toBe(2);
});

test("DJ generator render errors span the form width", async ({ page }) => {
	await page.addInitScript(() => {
		HTMLCanvasElement.prototype.getContext = new Proxy(
			HTMLCanvasElement.prototype.getContext,
			{
				apply(target, canvas, args) {
					if (canvas.width === 400 && canvas.height === 400)
						throw new Error("Test render failure");
					return Reflect.apply(target, canvas, args);
				},
			},
		);
	});
	await page.goto("/#djs");
	await page.getByRole("button", { name: "+ DJ", exact: true }).click();
	await page
		.getByRole("button", { name: "generate image", exact: true })
		.click();
	const generator = page.getByRole("dialog", {
		name: "Generate DJ image",
		exact: true,
	});
	const error = generator.getByRole("alert");
	await expect(error).toBeVisible();
	await expect(
		generator.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	const errorBounds = await error.boundingBox();
	const formBounds = await generator.locator("fieldset").boundingBox();
	expect(errorBounds?.width).toBe(formBounds?.width);
});

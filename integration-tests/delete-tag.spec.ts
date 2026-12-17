import { expect } from "@playwright/test";
import { test } from "./auth-fixtures.js";

test.use({
	baseURL: process.env.E2E_BASE_URL ?? "http://api:3000",
});
const tags = [
	{ id: 7, title: "Deletion target", color: "#123456", reviewed: true },
	{ id: 8, title: "Deletion remaining", color: "#abcdef", reviewed: true },
];
const impact = {
	tag: { id: 7, title: tags[0].title },
	shows: [{ id: 1, title: "Linked Show" }],
	djs: [
		{ id: 2, title: "Direct DJ", assignment: "direct" },
		{ id: 3, title: "Inherited DJ", assignment: "inherited" },
		{ id: 4, title: "Combined DJ", assignment: "both" },
	],
};
const row = (page: import("@playwright/test").Page) =>
	page
		.getByRole("row")
		.filter({ has: page.getByText(tags[0].title, { exact: true }) });
const dialog = (page: import("@playwright/test").Page) =>
	page.getByRole("alertdialog", { name: "Delete Tag?" });

test.beforeEach(async ({ page }) => {
	await page.route("**/api/admin/tags", (route) =>
		route.fulfill({ json: tags }),
	);
	await page.route("**/api/admin/tags/7/delete-impact", (route) =>
		route.fulfill({ json: impact }),
	);
	await page.goto("/#tags");
	await page.getByRole("button", { name: "table", exact: true }).click();
	await expect(row(page)).toBeVisible();
});

test("lists direct and inherited impact, contains focus, and restores focus on cancellation", async ({
	page,
}) => {
	let deletes = 0;
	await page.route("**/api/admin/remove-tag", (route) => {
		deletes++;
		return route.fulfill({ json: { id: 7 } });
	});
	const opener = row(page).getByRole("button", { name: "Delete", exact: true });
	for (const dismiss of ["Cancel", "Escape", "Backdrop"]) {
		await opener.click();
		const modal = dialog(page);
		await expect(
			modal.getByRole("button", { name: "Delete", exact: true }),
		).toBeEnabled();
		await expect(modal.getByRole("button", { name: "Cancel" })).toBeFocused();
		await expect(
			modal.getByRole("region", { name: "Affected Shows" }),
		).toContainText("Linked Show (#1)");
		await expect(
			modal.getByRole("region", { name: "Affected DJs" }),
		).toContainText("Inherited DJ (#3) — inherited through Shows");
		await expect(modal).toContainText(
			"Combined DJ (#4) — direct and inherited through Shows",
		);
		await page.keyboard.press("Shift+Tab");
		await expect(
			modal.getByRole("button", { name: "Delete", exact: true }),
		).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(modal.getByRole("button", { name: "Cancel" })).toBeFocused();
		if (dismiss === "Cancel")
			await modal.getByRole("button", { name: "Cancel" }).click();
		else if (dismiss === "Escape") await page.keyboard.press("Escape");
		else
			await page
				.getByRole("button", { name: "Dismiss message" })
				.click({ position: { x: 1, y: 1 } });
		await expect(modal).toBeHidden();
		await expect(opener).toBeFocused();
	}
	expect(deletes).toBe(0);
});

test("impact failures retry, late responses are ignored, and empty lists are explicit", async ({
	page,
}) => {
	let calls = 0;
	let release: (() => void) | undefined;
	await page.route("**/api/admin/tags/7/delete-impact", async (route) => {
		calls++;
		if (calls === 1) {
			await new Promise<void>((resolve) => {
				release = resolve;
			});
			await route.fulfill({ json: impact });
		} else if (calls === 2)
			await route.fulfill({
				status: 500,
				json: { error: "Internal Server Error" },
			});
		else await route.fulfill({ json: { ...impact, shows: [], djs: [] } });
	});
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	await expect(dialog(page)).toContainText("Loading affected");
	await expect(
		dialog(page).getByRole("button", { name: "Delete", exact: true }),
	).toBeDisabled();
	await expect.poll(() => release !== undefined).toBe(true);
	await page.keyboard.press("Escape");
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	await expect(dialog(page).getByRole("alert")).toContainText("HTTP 500");
	release?.();
	await expect(
		dialog(page).getByRole("button", { name: "Delete", exact: true }),
	).toBeDisabled();
	await dialog(page).getByRole("button", { name: "Retry" }).click();
	await expect(dialog(page)).toContainText("No Shows affected");
	await expect(dialog(page)).toContainText("No DJs affected");
	await expect(
		dialog(page).getByRole("button", { name: "Delete", exact: true }),
	).toBeEnabled();
});

test("pending deletion blocks dismissal and duplicate requests, failed deletion retries without losing search or sort", async ({
	page,
}) => {
	let deletes = 0;
	let release: (() => void) | undefined;
	await page.route("**/api/admin/remove-tag", async (route) => {
		deletes++;
		expect(route.request().postDataJSON()).toEqual({ id: 7 });
		if (deletes === 1) {
			await new Promise<void>((resolve) => {
				release = resolve;
			});
			await route.fulfill({
				status: 500,
				json: { error: "Internal Server Error" },
			});
		} else await route.fulfill({ json: { id: 7 } });
	});
	await page.getByRole("textbox", { name: "Search Tags" }).fill("Deletion");
	await page.getByRole("button", { name: /^title/ }).click();
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	await dialog(page)
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	await expect(
		dialog(page).getByRole("button", { name: "Deleting…" }),
	).toBeDisabled();
	await expect(
		dialog(page).getByRole("button", { name: "Cancel" }),
	).toBeDisabled();
	await page.keyboard.press("Escape");
	await page
		.getByRole("button", { name: "Dismiss message" })
		.click({ position: { x: 1, y: 1 } });
	await expect(dialog(page)).toBeVisible();
	await expect.poll(() => release !== undefined).toBe(true);
	expect(deletes).toBe(1);
	release?.();
	await expect(dialog(page).getByRole("alert")).toContainText("HTTP 500");
	await dialog(page)
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	await expect(dialog(page)).toBeHidden();
	await expect(row(page)).toHaveCount(0);
	await expect(page.getByRole("textbox", { name: "Search Tags" })).toHaveValue(
		"Deletion",
	);
	await expect(
		page.getByRole("textbox", { name: "Search Tags" }),
	).toBeFocused();
	await expect(
		page.getByRole("columnheader", { name: /^title/ }),
	).toHaveAttribute("aria-sort", "ascending");
	await expect(page.getByText(tags[1].title, { exact: true })).toBeVisible();
	expect(deletes).toBe(2);
});

for (const width of [390, 320])
	test(`long impact lists and actions are reachable at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await page.route("**/api/admin/tags/7/delete-impact", (route) =>
			route.fulfill({
				json: {
					...impact,
					shows: Array.from({ length: 30 }, (_, id) => ({
						id,
						title: `Long Show ${id} ${"x".repeat(80)}`,
					})),
				},
			}),
		);
		await row(page)
			.getByRole("button", { name: "Delete", exact: true })
			.click();
		const modal = dialog(page);
		await expect(modal).toContainText("Shows (30)");
		await expect(
			modal.getByRole("button", { name: "Delete", exact: true }),
		).toBeInViewport();
		await expect(
			modal.getByRole("button", { name: "Cancel" }),
		).toBeInViewport();
		expect(
			await modal.evaluate(
				(element) => element.scrollWidth <= element.clientWidth,
			),
		).toBe(true);
		await modal.getByRole("button", { name: "Cancel" }).click();
	});

const partial = {
	error: "Some Mixcloud updates need attention.",
	retryToken: "signed-retry-token",
	failures: [
		{
			showId: 2,
			title: "Failed Show",
			url: "https://www.mixcloud.com/odr/failed/",
			reason: "failed",
		},
	],
};
test("linked indicators reuse the up-right arrow and unlinked Shows stay plain", async ({
	page,
}) => {
	await page.route("**/api/admin/tags/7/delete-impact", (route) =>
		route.fulfill({
			json: {
				...impact,
				shows: [
					{ id: 1, title: "Linked Show", mixcloud_key: "/odr/linked/" },
					{ id: 2, title: "Unlinked Show" },
				],
			},
		}),
	);
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	const link = dialog(page).getByRole("link", {
		name: "Open Linked Show on Mixcloud",
	});
	await expect(link).toHaveText("↗");
	await expect(link).toHaveAttribute(
		"href",
		"https://www.mixcloud.com/odr/linked/",
	);
	await expect(
		dialog(page)
			.getByRole("region", { name: "Affected Shows" })
			.getByRole("link"),
	).toHaveCount(1);
	await expect(
		dialog(page).getByRole("region", { name: "Affected DJs" }),
	).toContainText("Combined DJ");
});
test("partial failure retries with the token and retains the archive until success", async ({
	page,
}) => {
	const payloads: unknown[] = [];
	await page.route("**/api/admin/remove-tag", (route) => {
		payloads.push(route.request().postDataJSON());
		return payloads.length === 1
			? route.fulfill({ status: 409, json: partial })
			: route.fulfill({ json: { id: 7 } });
	});
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	await dialog(page)
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	await expect(dialog(page)).toContainText(
		"Successful Mixcloud changes are already visible",
	);
	const failures = dialog(page).getByRole("region", {
		name: "Mixcloud updates needing attention",
	});
	await expect(failures.getByRole("link")).toHaveCount(1);
	await expect(failures.getByRole("link")).toHaveAttribute(
		"href",
		partial.failures[0].url,
	);
	await dialog(page)
		.getByRole("button", { name: "Retry", exact: true })
		.click();
	await expect(dialog(page)).toBeHidden();
	expect(payloads).toEqual([
		{ id: 7 },
		{ id: 7, retryToken: partial.retryToken },
	]);
});
test("rate limiting disables Retry but keeps Delete anyway available and locks pending actions", async ({
	page,
}) => {
	const payloads: unknown[] = [];
	let release: (() => void) | undefined;
	await page.route("**/api/admin/remove-tag", async (route) => {
		payloads.push(route.request().postDataJSON());
		if (payloads.length === 1)
			return route.fulfill({
				status: 409,
				json: {
					...partial,
					failures: [
						{
							...partial.failures[0],
							reason: "rate_limited",
							retryAfter: "60",
						},
					],
				},
			});
		await new Promise<void>((resolve) => {
			release = resolve;
		});
		return route.fulfill({ json: { id: 7 } });
	});
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	await dialog(page)
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	await expect(
		dialog(page).getByRole("button", { name: "Retry", exact: true }),
	).toBeDisabled();
	await expect(dialog(page)).toContainText("Mixcloud rate limit");
	await dialog(page).getByRole("button", { name: "Delete anyway" }).click();
	await expect(
		dialog(page).getByRole("button", { name: "Cancel" }),
	).toBeDisabled();
	await expect(
		dialog(page).getByRole("button", { name: "Delete anyway" }),
	).toBeDisabled();
	await page.keyboard.press("Escape");
	await expect(dialog(page)).toBeVisible();
	await expect.poll(() => release !== undefined).toBe(true);
	expect(payloads).toEqual([{ id: 7 }, { id: 7, action: "delete_anyway" }]);
	release?.();
	await expect(dialog(page)).toBeHidden();
});
test("Retry re-enables after the provider delay", async ({ page }) => {
	await page.clock.install();
	await page.route("**/api/admin/remove-tag", (route) =>
		route.fulfill({
			status: 409,
			json: {
				...partial,
				failures: [
					{ ...partial.failures[0], reason: "rate_limited", retryAfter: "2" },
				],
			},
		}),
	);
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	await dialog(page)
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	const retry = dialog(page).getByRole("button", {
		name: "Retry",
		exact: true,
	});
	await expect(retry).toBeDisabled();
	await page.clock.fastForward(3000);
	await expect(retry).toBeEnabled();
});
test("expired retry can reload impact and start a fresh attempt", async ({
	page,
}) => {
	const payloads: unknown[] = [];
	await page.route("**/api/admin/remove-tag", (route) => {
		payloads.push(route.request().postDataJSON());
		if (payloads.length === 1)
			return route.fulfill({ status: 409, json: partial });
		if (payloads.length === 2)
			return route.fulfill({
				status: 400,
				json: {
					error:
						"Invalid or expired tag deletion retry. Reload the impact and try again.",
				},
			});
		return route.fulfill({ json: { id: 7 } });
	});
	await row(page).getByRole("button", { name: "Delete", exact: true }).click();
	await dialog(page)
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	await dialog(page)
		.getByRole("button", { name: "Retry", exact: true })
		.click();
	await dialog(page).getByRole("button", { name: "Reload impact" }).click();
	await dialog(page)
		.getByRole("button", { name: "Delete", exact: true })
		.click();
	await expect(dialog(page)).toBeHidden();
	expect(payloads).toEqual([
		{ id: 7 },
		{ id: 7, retryToken: partial.retryToken },
		{ id: 7 },
	]);
});
for (const width of [1280, 390, 320]) {
	test(`partial-failure controls and URLs remain reachable at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.route("**/api/admin/remove-tag", (route) =>
			route.fulfill({
				status: 409,
				json: {
					...partial,
					failures: [
						{
							...partial.failures[0],
							url: `https://www.mixcloud.com/odr/${"long-show-".repeat(20)}/`,
						},
					],
				},
			}),
		);
		await row(page)
			.getByRole("button", { name: "Delete", exact: true })
			.click();
		await dialog(page)
			.getByRole("button", { name: "Delete", exact: true })
			.click();
		await expect(
			dialog(page).getByRole("button", { name: "Delete anyway" }),
		).toBeVisible();
		expect(
			await dialog(page).evaluate(
				(element) => element.scrollWidth <= element.clientWidth,
			),
		).toBe(true);
		await dialog(page)
			.getByRole("button", { name: "Delete anyway" })
			.scrollIntoViewIfNeeded();
		await expect(
			dialog(page).getByRole("button", { name: "Delete anyway" }),
		).toBeInViewport();
		await page.screenshot({ path: `/tmp/tag-deletion-partial-${width}.png` });
		await dialog(page).getByRole("button", { name: "Cancel" }).click();
		await expect(
			row(page).getByRole("button", { name: "Delete", exact: true }),
		).toBeFocused();
	});
}

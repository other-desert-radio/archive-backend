import { expect } from "@playwright/test";
import { loadDJ, openEditor, rowFor, save, test } from "./dj-fixtures.js";

test("alternate title persists, matches search without display, and can be cleared", async ({
	page,
	request,
	dj,
}) => {
	await page.goto("/admin/#djs");
	const dialog = await openEditor(page, dj.id);
	await dialog
		.getByLabel("alternate title", { exact: true })
		.fill("  Hidden Alias  ");
	await save(page);
	expect(await loadDJ(request, dj.id)).toMatchObject({
		title: dj.title,
		alt_title: "Hidden Alias",
	});
	await page.reload();
	await page.getByRole("textbox", { name: "Search DJs" }).fill("HIDDEN ALIAS");
	await expect(rowFor(page, dj.id)).toBeVisible();
	await expect(rowFor(page, dj.id)).not.toContainText("Hidden Alias");
	const editor = await openEditor(page, dj.id);
	await expect(
		editor.getByLabel("alternate title", { exact: true }),
	).toHaveValue("Hidden Alias");
	await editor.getByLabel("alternate title", { exact: true }).fill("   ");
	await save(page);
	expect(await loadDJ(request, dj.id)).not.toHaveProperty("alt_title");
});

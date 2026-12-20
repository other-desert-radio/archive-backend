import { expect } from "@playwright/test";
import {
	loadShow,
	openShowEditor,
	saveShow,
	showRequest,
	showRow,
	test,
} from "./show-fixtures.js";

test.beforeEach(async ({ page, show }) => {
	await page.goto("/#shows");
	await page.getByRole("button", { name: "table", exact: true }).click();
	await expect(showRow(page, show.id)).toBeVisible();
});

test("edits mixed tracklists as a local draft, retries failed saves and persists on reload", async ({
	page,
	request,
	show,
}) => {
	const parent = await openShowEditor(page, show.id);
	await expect(
		parent.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	const opener = parent.getByRole("button", {
		name: /(?:Add tracklist|edit)/,
		exact: true,
	});
	await opener.click();
	const editor = page.getByRole("dialog", {
		name: /(?:Add tracklist|Edit Tracklist)/,
		exact: true,
	});
	await expect(editor).toBeVisible();
	await expect(editor).toBeFocused();
	await expect(
		editor.getByRole("button", { name: "Save", exact: true }),
	).toBeVisible();
	await expect(
		editor.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await expect(
		editor.getByRole("button", { name: "Cancel", exact: true }),
	).toBeVisible();
	await page.keyboard.press("Shift+Tab");
	await expect(
		editor.getByRole("button", { name: "Cancel", exact: true }),
	).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(
		editor.getByRole("button", { name: "Automatic", exact: true }),
	).toBeFocused();
	await editor.getByRole("button", { name: "Manual", exact: true }).click();
	await expect(parent).toBeHidden();
	const first = editor.getByRole("group", {
		name: "Tracklist row 1",
		exact: true,
	});
	await first.getByLabel("artist", { exact: true }).fill(" Artist ");
	await first.getByLabel("song", { exact: true }).fill(" Song ");
	await first.getByLabel("timestamp").fill("3:70");
	await expect(
		editor.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await expect(
		first.getByText("Timestamp must use", { exact: false }),
	).toBeVisible();
	await expect(first.getByLabel("timestamp")).toHaveCSS(
		"border-top-color",
		"rgb(255, 44, 44)",
	);
	await first.getByLabel("timestamp").fill("3:07");
	await editor
		.getByRole("button", { name: "+ Add track", exact: true })
		.click();
	const second = editor.getByRole("group", {
		name: "Tracklist row 2",
		exact: true,
	});
	await second.getByLabel("artist", { exact: true }).fill("clear me");
	await second.getByLabel("song", { exact: true }).fill("clear me");
	await second.getByLabel("timestamp").fill("0:00");
	await second.getByLabel("type", { exact: true }).selectOption("chapter");
	await expect(second.getByLabel("chapter", { exact: true })).toHaveValue("");
	await expect(second.getByLabel("timestamp")).toHaveValue("0:00");
	await second.getByLabel("chapter", { exact: true }).fill("Intro");
	await expect(
		editor.getByText("Enter timestamp as m:ss or h:mm:ss", { exact: true }),
	).toBeVisible();
	await editor.getByRole("button", { name: "Save", exact: true }).click();
	await expect(editor).toBeHidden();
	await expect(opener).toBeFocused();
	await expect(
		parent.getByRole("button", { name: "edit", exact: true }),
	).toBeVisible();
	expect((await loadShow(request, show.id)).tracklist).toEqual([]);
	await page.route(
		"**/api/admin/modify-show",
		async (route) => {
			await route.fulfill({
				status: 500,
				json: { error: "Tracklist save failed" },
			});
		},
		{ times: 1 },
	);
	await parent.getByRole("button", { name: "Save", exact: true }).click();
	await expect(parent.getByRole("alert")).toContainText(
		"Tracklist save failed",
	);
	await expect(
		parent.getByRole("button", { name: "edit", exact: true }),
	).toBeVisible();
	await saveShow(page);
	expect((await loadShow(request, show.id)).tracklist).toEqual([
		{ artist: "Artist", song: "Song", start_time: 187 },
		{ chapter: "Intro", start_time: 0 },
	]);
	await page.reload();
	await openShowEditor(page, show.id);
	await expect(
		parent.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await opener.click();
	await first.getByLabel("song", { exact: true }).fill("changed");
	await first.getByLabel("song", { exact: true }).fill("Song");
	await expect(
		editor.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await editor.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(
		parent.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await opener.click();
	await first.getByLabel("song", { exact: true }).fill("Another song");
	await editor.getByRole("button", { name: "Save", exact: true }).click();
	await expect(
		parent.getByRole("button", { name: "Save", exact: true }),
	).toBeEnabled();
	await opener.click();
	await first.getByLabel("song", { exact: true }).fill("Song");
	await editor.getByRole("button", { name: "Save", exact: true }).click();
	await expect(
		parent.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
});

test("editor and parent discard are independent; deleting all entries clears the list", async ({
	page,
	request,
	show,
}) => {
	await request.post("/api/admin/modify-show", {
		data: {
			...showRequest(show),
			tracklist: [{ chapter: "Opening", start_time: null }],
		},
	});
	await page.reload();
	const parent = await openShowEditor(page, show.id);
	const open = () =>
		parent
			.getByRole("button", { name: /(?:Add tracklist|edit)/, exact: true })
			.click();
	const editor = page.getByRole("dialog", {
		name: /(?:Add tracklist|Edit Tracklist)/,
		exact: true,
	});
	await open();
	await expect(
		editor.getByRole("button", { name: "Manual", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	await editor.getByLabel("chapter", { exact: true }).fill("Discard this");
	await page.keyboard.press("Escape");
	const discard = page.getByRole("alertdialog");
	await expect(
		discard.getByRole("button", { name: "Keep editing" }),
	).toBeFocused();
	await discard.getByRole("button", { name: "Keep editing" }).click();
	await expect(editor.getByLabel("chapter", { exact: true })).toHaveValue(
		"Discard this",
	);
	await editor.getByRole("button", { name: "Cancel", exact: true }).click();
	await discard.getByRole("button", { name: "Discard changes" }).click();
	await expect(
		parent.getByRole("button", { name: "edit", exact: true }),
	).toBeVisible();
	await open();
	await editor.getByRole("button", { name: "Remove row 1" }).click();
	await editor.getByRole("button", { name: "Save", exact: true }).click();
	await parent.getByRole("button", { name: "Cancel", exact: true }).click();
	await discard.getByRole("button", { name: "Discard changes" }).click();
	expect((await loadShow(request, show.id)).tracklist).toEqual([
		{ chapter: "Opening", start_time: null },
	]);
	await openShowEditor(page, show.id);
	await open();
	await editor.getByRole("button", { name: "Remove row 1" }).click();
	await editor.getByRole("button", { name: "Save", exact: true }).click();
	await saveShow(page);
	expect((await loadShow(request, show.id)).tracklist).toEqual([]);
});

for (const width of [1280, 390, 320]) {
	test(`tracklist action and editor fit and scroll at ${width}px`, async ({
		page,
		request,
		show,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await request.post("/api/admin/modify-show", {
			data: {
				...showRequest(show),
				tracklist: Array.from({ length: 8 }, (_, index) =>
					index < 2 || index >= 4
						? {
								artist: "Long artist name",
								song: "Song with a long title",
								start_time: index * 600,
							}
						: { chapter: "Chapter with a long title", start_time: null },
				),
			},
		});
		await page.reload();
		const parent = await openShowEditor(page, show.id);
		await parent
			.getByRole("button", { name: "edit", exact: true })
			.scrollIntoViewIfNeeded();
		await page.screenshot({ path: `/tmp/tracklist-preview-${width}.png` });
		await parent
			.getByRole("button", { name: /(?:Add tracklist|edit)/, exact: true })
			.click();
		const editor = page.getByRole("dialog", {
			name: /(?:Add tracklist|Edit Tracklist)/,
			exact: true,
		});
		await expect(editor).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		expect(
			await editor.evaluate(
				(element) => element.scrollWidth <= element.clientWidth,
			),
		).toBe(true);
		const tracks = editor
			.getByRole("group", { name: "Tracklist row 1", exact: true })
			.locator("..");
		expect(
			await tracks.evaluate(
				(element) => element.scrollHeight > element.clientHeight,
			),
		).toBe(true);
		await expect(
			editor.getByRole("button", { name: "+ Add track", exact: true }),
		).toBeInViewport();
		await expect(
			editor.getByRole("button", { name: "Save", exact: true }),
		).toBeInViewport();
		await expect(
			editor.getByRole("button", { name: "Cancel", exact: true }),
		).toBeInViewport();
		if (width === 1280) expect((await editor.boundingBox())?.width).toBe(1080);
		const rows = editor.getByRole("group", { name: /^Tracklist row / });
		const assertLabels = async (expected: boolean[]) => {
			for (const [index, visible] of expected.entries()) {
				const row = rows.nth(index);
				expect(
					await row
						.locator("label")
						.evaluateAll((labels) =>
							labels.every(
								(label) => getComputedStyle(label).position !== "absolute",
							),
						),
				).toBe(visible);
				await expect(row.getByLabel("type", { exact: true })).toBeVisible();
			}
		};
		await assertLabels([true, false, true, false, true, false, false, false]);
		await page.screenshot({ path: `/tmp/tracklist-editor-${width}.png` });
		await rows
			.nth(1)
			.getByLabel("type", { exact: true })
			.selectOption("chapter");
		await assertLabels([true, true, false, false, true, false, false, false]);
		await rows
			.nth(1)
			.getByLabel("chapter", { exact: true })
			.fill("Changed chapter");
		await editor
			.getByRole("button", { name: "Remove row 1", exact: true })
			.click();
		await assertLabels([true, false, false, true, false, false, false]);

		await editor
			.getByRole("button", { name: "+ Add track", exact: true })
			.click();
		const last = editor.getByRole("group", {
			name: "Tracklist row 8",
			exact: true,
		});
		await last.getByLabel("artist", { exact: true }).fill("Last artist");
		await last.getByLabel("song", { exact: true }).fill("Last song");
		await editor.getByRole("button", { name: "Save", exact: true }).click();
		await expect(parent).toBeVisible();
	});
}

test("empty tracklists start in Automatic, preserve Manual until discard, and reopen cleanly", async ({
	page,
	show,
}) => {
	const parent = await openShowEditor(page, show.id);
	const opener = parent.getByRole("button", {
		name: "Add tracklist",
		exact: true,
	});
	await opener.click();
	const editor = page.getByRole("dialog", {
		name: "Add tracklist",
		exact: true,
	});
	await expect(
		editor.getByRole("group", { name: /^Tracklist row / }),
	).toHaveCount(0);
	await editor.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	await expect(
		parent.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await opener.click();
	await expect(
		editor.getByRole("group", { name: /^Tracklist row / }),
	).toHaveCount(0);
	await editor.getByRole("button", { name: "Manual", exact: true }).click();
	await editor.getByRole("button", { name: "Automatic", exact: true }).click();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	await editor.getByRole("button", { name: "Manual", exact: true }).click();
	await editor
		.getByRole("textbox", { name: "song", exact: true })
		.fill("Draft");
	await editor.getByRole("button", { name: "Automatic", exact: true }).click();
	const confirm = page.getByRole("alertdialog");
	await expect(confirm).toContainText(
		"pasted tracklist is the source of truth",
	);
	await expect(
		confirm.getByRole("button", { name: "Keep editing" }),
	).toBeFocused();
	await confirm.getByRole("button", { name: "Keep editing" }).click();
	await expect(
		editor.getByRole("textbox", { name: "song", exact: true }),
	).toHaveValue("Draft");
	await editor.getByRole("button", { name: "Automatic", exact: true }).click();
	await confirm.getByRole("button", { name: "Discard changes" }).click();
	await expect(
		editor.getByRole("button", { name: "Automatic", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(
		editor.getByRole("group", { name: /^Tracklist row / }),
	).toHaveCount(0);
	await editor.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(confirm).toBeHidden();
	await opener.click();
	await editor.getByRole("button", { name: "Manual", exact: true }).click();
	await editor
		.getByRole("textbox", { name: "song", exact: true })
		.fill("Draft");
	await page.keyboard.press("Escape");
	await expect(page.getByRole("alertdialog")).toBeVisible();
});

for (const width of [1280, 390, 320]) {
	test(`paste controls retain source and format across modes at ${width}px`, async ({
		page,
		show,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		const parent = await openShowEditor(page, show.id);
		await parent
			.getByRole("button", { name: "Add tracklist", exact: true })
			.click();
		const editor = page.getByRole("dialog", {
			name: "Add tracklist",
			exact: true,
		});
		const source = editor.getByRole("textbox", {
			name: "Paste tracklist",
			exact: true,
		});
		const format = editor.getByRole("combobox", {
			name: "Format",
			exact: true,
		});
		await expect(source).toHaveValue("");
		await expect(format).toHaveValue("Song - Artist");
		await expect(
			editor.getByRole("button", { name: "Save", exact: true }),
		).toBeDisabled();
		await format.selectOption("Artist - Song");
		await source.fill("JOE HARVEY-WHYTE - Rørvikelva\nXEXA - Kizomba 003");
		await editor.getByRole("button", { name: "Manual", exact: true }).click();
		await expect(source).toBeHidden();
		await editor
			.getByRole("button", { name: "Automatic", exact: true })
			.click();
		await expect(source).toHaveValue(
			"JOE HARVEY-WHYTE - Rørvikelva\nXEXA - Kizomba 003",
		);
		await expect(format).toHaveValue("Artist - Song");
		await expect(source).toBeInViewport();
		await expect(format).toBeInViewport();
		await expect(
			editor.getByRole("button", { name: "Cancel", exact: true }),
		).toBeInViewport();
		expect(
			await editor.evaluate((node) => node.scrollWidth <= node.clientWidth),
		).toBe(true);
		await page.evaluate(() => document.fonts.ready);
		await page.screenshot({ path: `/tmp/tracklist-paste-${width}.png` });
		await editor.getByRole("button", { name: "Cancel", exact: true }).click();
		const discard = page.getByRole("alertdialog");
		await expect(discard).toBeVisible();
		await discard.getByRole("button", { name: "Keep editing" }).click();
		await expect(source).toHaveValue(
			"JOE HARVEY-WHYTE - Rørvikelva\nXEXA - Kizomba 003",
		);
		await editor.getByRole("button", { name: "Cancel", exact: true }).click();
		await discard.getByRole("button", { name: "Discard changes" }).click();
		await parent
			.getByRole("button", { name: "Add tracklist", exact: true })
			.click();
		await expect(source).toHaveValue("");
		await expect(format).toHaveValue("Song - Artist");
	});
}

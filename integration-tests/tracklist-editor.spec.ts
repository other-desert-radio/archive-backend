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
			name: "Paste tracklist below",
			exact: true,
		});
		const format = editor.getByRole("combobox", {
			name: "Format",
			exact: true,
		});
		await expect(source).toHaveValue("");
		await expect(format).toHaveValue("##. Song - Artist");
		await expect(
			editor.getByRole("button", { name: "Save", exact: true }),
		).toBeDisabled();
		const divider = editor.getByRole("textbox", {
			name: "Divider",
			exact: true,
		});
		await expect(divider).toHaveValue("-");
		await divider.fill(" - ");
		await format.selectOption("Artist - Song");
		await source.fill("JOE HARVEY-WHYTE - Rørvikelva\nXEXA - Kizomba 003");
		await expect(
			editor.getByRole("group", { name: /^Tracklist row / }),
		).toHaveCount(2);
		await expect(
			editor.getByRole("textbox", { name: "timestamp" }),
		).toHaveCount(0);
		await expect(
			editor.getByRole("button", { name: /^Remove row / }),
		).toHaveCount(0);
		await expect(
			editor.getByRole("button", { name: "+ Add track", exact: true }),
		).toHaveCount(0);
		await editor.getByRole("button", { name: "Manual", exact: true }).click();
		await expect(source).toBeHidden();
		await editor
			.getByRole("button", { name: "Automatic", exact: true })
			.click();
		await expect(source).toHaveValue(
			"JOE HARVEY-WHYTE - Rørvikelva\nXEXA - Kizomba 003",
		);
		await expect(format).toHaveValue("Artist - Song");
		await expect(divider).toHaveValue(" - ");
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
		await source.fill(
			[
				...Array.from(
					{ length: 12 },
					(_, index) => `Long artist ${index + 1} - Song ${index + 1}`,
				),
				...Array.from({ length: 20 }, () => "Missing separator"),
			].join("\n"),
		);
		await expect(
			editor.getByRole("group", { name: /^Tracklist row / }),
		).toHaveCount(12);
		await expect(
			editor.getByRole("button", { name: "Save", exact: true }),
		).toBeDisabled();
		const errors = editor.getByRole("alert", {
			name: "Tracklist parsing errors",
		});
		await source.press("Tab");
		await expect(errors).toBeFocused();
		expect(
			await errors.evaluate((node) => node.scrollHeight > node.clientHeight),
		).toBe(true);
		await expect(
			editor.getByRole("button", { name: "Save", exact: true }),
		).toBeInViewport();
		await expect(
			editor.getByRole("button", { name: "Cancel", exact: true }),
		).toBeInViewport();
		await page.screenshot({
			path: `/tmp/tracklist-parsed-errors-${width}.png`,
		});
		await source.fill("JOE HARVEY-WHYTE - Rørvikelva\nXEXA - Kizomba 003");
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
		await expect(format).toHaveValue("##. Song - Artist");
		await expect(divider).toHaveValue("-");
	});
}

test("custom dividers regenerate literal matches and line numbers follow source scrolling", async ({
	page,
	show,
}) => {
	const parent = await openShowEditor(page, show.id);
	await parent
		.getByRole("button", { name: "Add tracklist", exact: true })
		.click();
	const editor = page.getByRole("dialog", {
		name: "Add tracklist",
		exact: true,
	});
	const source = editor.getByRole("textbox", {
		name: "Paste tracklist below",
		exact: true,
	});
	const divider = editor.getByRole("textbox", { name: "Divider", exact: true });
	const format = editor.getByRole("combobox", { name: "Format", exact: true });
	const save = editor.getByRole("button", { name: "Save", exact: true });
	const rows = editor.getByRole("group", { name: /^Tracklist row / });
	const numbers = editor.locator("pre[aria-hidden=true]");
	await expect(divider).toHaveValue("-");
	await expect(format.locator("option:checked")).toHaveText("##. Song-Artist");
	await expect(numbers).toHaveText("1");
	await source.fill("1. Song - Artist\n\nMissing divider");
	await expect(numbers).toHaveText("1\n2\n3");
	await expect(editor.getByRole("alert")).toContainText(
		"Line 3: Expected ##. Song-Artist.",
	);
	await expect(rows).toHaveCount(1);
	await source.focus();
	await expect(source.locator("..")).toHaveCSS("outline-style", "solid");
	await expect(source.locator("..")).toHaveCSS("outline-width", "1px");
	await divider.fill("$&");
	await expect(rows).toHaveCount(0);
	await expect(save).toBeDisabled();
	await expect(format.locator("option:checked")).toHaveText("##. Song$&Artist");
	await source.fill("Song$&Artist");
	await expect(rows.nth(0).getByLabel("song", { exact: true })).toHaveValue(
		"Song",
	);
	await expect(rows.nth(0).getByLabel("artist", { exact: true })).toHaveValue(
		"Artist",
	);
	await expect(save).toBeEnabled();
	await format.selectOption("Artist - Song");
	await expect(rows.nth(0).getByLabel("artist", { exact: true })).toHaveValue(
		"Song",
	);
	await divider.fill("");
	await expect(rows).toHaveCount(0);
	await expect(save).toBeDisabled();
	await expect(editor.getByRole("alert")).toContainText("Enter a divider.");
	await divider.fill(" / ");
	await source.fill(
		Array.from(
			{ length: 40 },
			(_, index) => `Artist ${index + 1} / Song ${index + 1}`,
		).join("\n"),
	);
	await expect(rows).toHaveCount(40);
	await expect(numbers).toHaveText(
		Array.from({ length: 40 }, (_, index) => index + 1).join("\n"),
	);
	await source.press("ControlOrMeta+End");
	await expect
		.poll(() => source.evaluate((node) => node.scrollTop))
		.toBeGreaterThan(0);
	await expect
		.poll(async () =>
			Math.abs(
				(await source.evaluate((node) => node.scrollTop)) -
					(await numbers.evaluate((node) => node.scrollTop)),
			),
		)
		.toBeLessThan(1);
	await expect(source).toHaveAttribute("wrap", "off");
	const bottomScroll = await source.evaluate((node) => node.scrollTop);
	await source.press("ControlOrMeta+Home");
	await expect
		.poll(() => source.evaluate((node) => node.scrollTop))
		.toBeLessThan(bottomScroll);
	await expect
		.poll(async () =>
			Math.abs(
				(await source.evaluate((node) => node.scrollTop)) -
					(await numbers.evaluate((node) => node.scrollTop)),
			),
		)
		.toBeLessThan(1);
	await editor.getByRole("button", { name: "Manual", exact: true }).click();
	await editor.getByRole("button", { name: "Automatic", exact: true }).click();
	await expect(page.getByRole("alertdialog")).toBeHidden();
	await expect(divider).toHaveValue(" / ");
	await expect(rows).toHaveCount(40);
});

test("Automatic replaces edited rows from source and format, reports errors and saves the reviewed draft", async ({
	page,
	request,
	show,
}) => {
	const parent = await openShowEditor(page, show.id);
	await parent
		.getByRole("button", { name: "Add tracklist", exact: true })
		.click();
	const editor = page.getByRole("dialog", {
		name: "Add tracklist",
		exact: true,
	});
	const source = editor.getByRole("textbox", {
		name: "Paste tracklist below",
		exact: true,
	});
	const format = editor.getByRole("combobox", { name: "Format", exact: true });
	const rows = editor.getByRole("group", { name: /^Tracklist row / });
	const save = editor.getByRole("button", { name: "Save", exact: true });
	await editor
		.getByRole("textbox", { name: "Divider", exact: true })
		.fill(" - ");
	await source.fill(
		"Song - Artist\n\nMissing separator\nLast song - Last artist",
	);
	await expect(rows).toHaveCount(2);
	await expect(rows.nth(0).getByLabel("artist", { exact: true })).toHaveValue(
		"Artist",
	);
	await expect(rows.nth(1).getByLabel("song", { exact: true })).toHaveValue(
		"Last song",
	);
	await expect(editor.getByRole("alert")).toContainText(
		"Line 3: Expected ##. Song - Artist.",
	);
	await expect(source).toHaveAttribute("aria-invalid", "true");
	await expect(save).toBeDisabled();
	await source.fill("Song - Artist\nLast song - Last artist");
	await expect(editor.getByRole("alert")).toHaveCount(0);
	await expect(save).toBeEnabled();
	await rows.nth(0).getByLabel("artist", { exact: true }).fill("Edited artist");
	await source.fill(
		"Song - Artist\nLast song - Last artist\nThird song - Third artist",
	);
	await expect(rows).toHaveCount(3);
	await expect(rows.nth(0).getByLabel("artist", { exact: true })).toHaveValue(
		"Artist",
	);
	await format.selectOption("Artist - Song");
	await expect(rows.nth(0).getByLabel("artist", { exact: true })).toHaveValue(
		"Song",
	);
	await expect(rows.nth(0).getByLabel("song", { exact: true })).toHaveValue(
		"Artist",
	);
	await source.fill("");
	await expect(rows).toHaveCount(0);
	await expect(save).toBeDisabled();
	await source.fill("Artist - Song\nHost - Intro");
	await rows.nth(1).getByLabel("type", { exact: true }).selectOption("chapter");
	await expect(rows.nth(1).getByLabel("chapter", { exact: true })).toHaveValue(
		"",
	);
	await rows.nth(1).getByLabel("chapter", { exact: true }).fill("Intro");
	await save.click();
	expect((await loadShow(request, show.id)).tracklist).toEqual([]);
	await saveShow(page);
	expect((await loadShow(request, show.id)).tracklist).toEqual([
		{ artist: "Artist", song: "Song", start_time: null },
		{ chapter: "Intro", start_time: null },
	]);
	await page.reload();
	await openShowEditor(page, show.id);
	await parent.getByRole("button", { name: "edit", exact: true }).click();
	await expect(
		page
			.getByRole("dialog", { name: "Edit Tracklist" })
			.getByRole("button", { name: "Manual", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
});

test("Manual preserves parsed rows, warns only on differences, and discard regenerates the retained source", async ({
	page,
	show,
}) => {
	const parent = await openShowEditor(page, show.id);
	await parent
		.getByRole("button", { name: "Add tracklist", exact: true })
		.click();
	const editor = page.getByRole("dialog", {
		name: "Add tracklist",
		exact: true,
	});
	const source = editor.getByRole("textbox", {
		name: "Paste tracklist below",
		exact: true,
	});
	const manual = editor.getByRole("button", { name: "Manual", exact: true });
	const automatic = editor.getByRole("button", {
		name: "Automatic",
		exact: true,
	});
	const song = editor.getByRole("textbox", { name: "song", exact: true });
	const confirm = page.getByRole("alertdialog");
	await editor
		.getByRole("textbox", { name: "Divider", exact: true })
		.fill(" - ");
	await source.fill("Song - Artist");
	await manual.click();
	await expect(song).toHaveValue("Song");
	await expect(
		editor.getByRole("textbox", { name: "timestamp", exact: true }),
	).toHaveValue("");
	await automatic.click();
	await expect(confirm).toBeHidden();
	await manual.click();
	await song.fill("Changed");
	await song.fill("Song");
	await automatic.click();
	await expect(confirm).toBeHidden();
	await manual.click();
	await song.fill("Changed");
	await editor
		.getByRole("textbox", { name: "timestamp", exact: true })
		.fill("0:30");
	await automatic.click();
	await expect(confirm).toBeVisible();
	await expect(
		confirm.getByRole("button", { name: "Keep editing" }),
	).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(song).toHaveValue("Changed");
	await expect(automatic).toBeFocused();
	await automatic.click();
	await confirm.getByRole("button", { name: "Keep editing" }).click();
	await expect(song).toHaveValue("Changed");
	await automatic.click();
	await confirm.getByRole("button", { name: "Discard changes" }).click();
	await expect(source).toHaveValue("Song - Artist");
	await expect(song).toHaveValue("Song");
	await expect(
		editor.getByRole("textbox", { name: "timestamp", exact: true }),
	).toHaveCount(0);
	await manual.click();
	await expect(
		editor.getByRole("textbox", { name: "timestamp", exact: true }),
	).toHaveValue("");
	await editor
		.getByRole("button", { name: "Remove row 1", exact: true })
		.click();
	await automatic.click();
	await expect(confirm).toBeVisible();
	await confirm.getByRole("button", { name: "Discard changes" }).click();
	await expect(song).toHaveValue("Song");
});

test("existing tracklists require confirmation before replacing them with an empty source", async ({
	page,
	request,
	show,
}) => {
	await request.post("/api/admin/modify-show", {
		data: {
			...showRequest(show),
			tracklist: [{ chapter: "Opening", start_time: 0 }],
		},
	});
	await page.reload();
	const parent = await openShowEditor(page, show.id);
	await parent.getByRole("button", { name: "edit", exact: true }).click();
	const editor = page.getByRole("dialog", {
		name: "Edit Tracklist",
		exact: true,
	});
	await editor.getByRole("button", { name: "Automatic", exact: true }).click();
	const confirm = page.getByRole("alertdialog");
	await expect(confirm).toBeVisible();
	await confirm.getByRole("button", { name: "Keep editing" }).click();
	await expect(
		editor.getByRole("textbox", { name: "chapter", exact: true }),
	).toHaveValue("Opening");
	await editor.getByRole("button", { name: "Automatic", exact: true }).click();
	await confirm.getByRole("button", { name: "Discard changes" }).click();
	await expect(
		editor.getByRole("group", { name: /^Tracklist row / }),
	).toHaveCount(0);
	await expect(
		editor.getByRole("button", { name: "Save", exact: true }),
	).toBeDisabled();
	await editor
		.getByRole("textbox", { name: "Paste tracklist below", exact: true })
		.fill("New song — New artist");
	await editor.getByRole("button", { name: "Save", exact: true }).click();
	await saveShow(page);
	expect((await loadShow(request, show.id)).tracklist).toEqual([
		{ song: "New song", artist: "New artist", start_time: null },
	]);
});

import { expect, test } from "bun:test";
import { generateMixcloudTitle } from "../../src/utils/mixcloud/index.js";

test("formats show dates and selected DJ order", () => {
	expect(
		generateMixcloudTitle(
			["Justin Paszul"],
			" Constant Coverage #2 ",
			"2026-10-19",
		),
	).toBe("Justin Paszul - Constant Coverage #2, October 19, 2026");
	expect(generateMixcloudTitle(["B", "A"], "Show", "2026-01-01")).toBe(
		"B + A - Show, January 1, 2026",
	);
});
test("uses available fields without dangling separators", () => {
	for (const [names, title, date, expected] of [
		[[], "", "", ""],
		[[], "Show", "", "Show"],
		[["DJ"], "", "", "DJ"],
		[["DJ"], "Show", "", "DJ - Show"],
		[[], "", "2026-01-01", "January 1, 2026"],
		[[], "Show", "2026-01-01", "Show, January 1, 2026"],
		[["DJ"], " ", "2026-01-01", "DJ, January 1, 2026"],
		[["DJ"], "Show", "2026-02-30", "DJ - Show"],
	] as const)
		expect(generateMixcloudTitle([...names], title, date)).toBe(expected);
});

test("preserves lowercase DJ names and the supplied show title", () => {
	expect(
		generateMixcloudTitle(["garrepi"], "Wall Drug South Dakota", "2026-06-08"),
	).toBe("garrepi - Wall Drug South Dakota, June 8, 2026");
});

test("places the Special before DJs and the show title", () => {
	expect(generateMixcloudTitle([], "Show", "2026-10-19", " Festival ")).toBe(
		"Festival - Show, October 19, 2026",
	);
	expect(
		generateMixcloudTitle(
			["DJ One", "DJ Two"],
			"Show",
			"2026-10-19",
			"Festival",
		),
	).toBe("Festival - DJ One + DJ Two - Show, October 19, 2026");
	expect(generateMixcloudTitle(["DJ"], "Show", "", " ")).toBe("DJ - Show");
});

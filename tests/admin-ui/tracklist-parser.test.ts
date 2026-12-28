import { expect, test } from "bun:test";
import {
	defaultTracklistParser,
	parseTracklist,
	tracklistParsers,
} from "../../src/admin-ui/components/shows/tracklist-editor-modal/tracklist-parser.js";

for (const parser of tracklistParsers) {
	test(`parses ${parser.title}, trims fields and ignores blank lines`, () => {
		const line =
			parser.title !== "Artist - Song"
				? " Rørvikelva — JOE HARVEY-WHYTE "
				: " JOE HARVEY-WHYTE — Rørvikelva ";
		expect(
			parseTracklist(`\r\n${line}\r\n \r\n${line}\n`, parser, " — "),
		).toEqual({
			entries: Array.from({ length: 2 }, () => ({
				artist: "JOE HARVEY-WHYTE",
				song: "Rørvikelva",
				start_time: null,
			})),
			errors: [],
		});
	});
}

test("splits at the first spaced hyphen and preserves punctuation and Unicode", () => {
	expect(
		parseTracklist(
			"Ojämna Lag - ISHAAQ - AARKISTRA\nTechno - Π. ΔΙΟΝΎΣΙΟΣ ΤΑΜΠΆΚΗΣ",
			defaultTracklistParser,
			" - ",
		),
	).toEqual({
		entries: [
			{ song: "Ojämna Lag", artist: "ISHAAQ - AARKISTRA", start_time: null },
			{ song: "Techno", artist: "Π. ΔΙΟΝΎΣΙΟΣ ΤΑΜΠΆΚΗΣ", start_time: null },
		],
		errors: [],
	});
});

test("retains valid rows and reports original line numbers for invalid lines", () => {
	const result = parseTracklist(
		"Song - Artist\n\nSong-Artist\n - Artist\nSong - \nSong- Artist\nSong -Artist\nLast - Name",
		defaultTracklistParser,
		" - ",
	);
	expect(result.entries).toEqual([
		{ song: "Song", artist: "Artist", start_time: null },
		{ song: "Last", artist: "Name", start_time: null },
	]);
	expect(result.errors).toEqual(
		[3, 4, 5, 6, 7].map((line) => ({
			line,
			message: "Expected ##. Song - Artist.",
		})),
	);
});

test("empty and whitespace-only source produce no entries or errors", () => {
	for (const input of ["", " \n\t\r\n  "]) {
		expect(parseTracklist(input, defaultTracklistParser)).toEqual({
			entries: [],
			errors: [],
		});
	}
});

test("custom dividers are literal text in both formats, including regex syntax", () => {
	for (const divider of [
		"-",
		"|",
		" / ",
		"to",
		".*",
		"[x]",
		"$&",
		"\\",
		"(?<artist>.*)",
		" 🎶 ",
		" ",
	]) {
		for (const parser of tracklistParsers) {
			const text =
				parser.title !== "Artist - Song"
					? `Song${divider}Artist`
					: `Artist${divider}Song`;
			expect(parseTracklist(text, parser, divider)).toEqual({
				entries: [{ song: "Song", artist: "Artist", start_time: null }],
				errors: [],
			});
		}
	}
});

test("requires the configured divider, including its spaces", () => {
	for (const text of [
		"Song-Artist",
		"Song - Artist",
		"Song—Artist",
		"Song —Artist",
		"Song— Artist",
	]) {
		expect(parseTracklist(text, defaultTracklistParser, " — ")).toEqual({
			entries: [],
			errors: [{ line: 1, message: "Expected ##. Song — Artist." }],
		});
	}
});

test("empty dividers produce errors rather than splitting each character", () => {
	expect(
		parseTracklist("SongArtist\n\nOther", defaultTracklistParser, ""),
	).toEqual({
		entries: [],
		errors: [1, 3].map((line) => ({ line, message: "Enter a divider." })),
	});
});

test("divider text stays literal in error messages", () => {
	expect(
		parseTracklist("Missing divider", defaultTracklistParser, "$&").errors,
	).toEqual([{ line: 1, message: "Expected ##. Song$&Artist." }]);
});

test("default format strips optional numbering and whitespace", () => {
	for (const prefix of ["", "1 ", "2. ", "17.\t  ", "100   "]) {
		expect(
			parseTracklist(`  ${prefix}Song  -  Artist  `, defaultTracklistParser),
		).toEqual({
			entries: [{ song: "Song", artist: "Artist", start_time: null }],
			errors: [],
		});
	}
});
test("plain formats preserve names starting with numbers", () => {
	for (const parser of tracklistParsers.filter(
		(parser) => parser !== defaultTracklistParser,
	)) {
		expect(parseTracklist("1. Name - 2 Artist", parser).entries).toEqual([
			parser.title === "Song - Artist"
				? { song: "1. Name", artist: "2 Artist", start_time: null }
				: { artist: "1. Name", song: "2 Artist", start_time: null },
		]);
	}
});

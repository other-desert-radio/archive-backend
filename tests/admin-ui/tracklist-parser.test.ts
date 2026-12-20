import { expect, test } from "bun:test";
import {
	parseTracklist,
	tracklistParsers,
} from "../../src/admin-ui/components/shows/tracklist-editor-modal/tracklist-parser.js";

for (const parser of tracklistParsers) {
	test(`parses ${parser.title}, trims fields and ignores blank lines`, () => {
		const line =
			parser.title === "Song - Artist"
				? " Rørvikelva - JOE HARVEY-WHYTE "
				: " JOE HARVEY-WHYTE - Rørvikelva ";
		expect(parseTracklist(`\r\n${line}\r\n \r\n${line}\n`, parser)).toEqual({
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
			tracklistParsers[0],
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
		"Song - Artist\n\nSong-Artist\n - Artist\nSong - \nSong- Artist\nSong -Artist\nLast\t-\tName",
		tracklistParsers[0],
	);
	expect(result.entries).toEqual([
		{ song: "Song", artist: "Artist", start_time: null },
		{ song: "Last", artist: "Name", start_time: null },
	]);
	expect(result.errors).toEqual(
		[3, 4, 5, 6, 7].map((line) => ({
			line,
			message: "Expected Song - Artist.",
		})),
	);
});

test("empty and whitespace-only source produce no entries or errors", () => {
	for (const input of ["", " \n\t\r\n  "]) {
		expect(parseTracklist(input, tracklistParsers[0])).toEqual({
			entries: [],
			errors: [],
		});
	}
});

import type { ShowTracklistEntry } from "../../../../db/types.js";

export type TracklistParser = {
	title: string;
	expression: RegExp;
	hasTimestamps: boolean;
};

export const defaultTracklistParser: TracklistParser = {
	title: "Song - Artist",
	expression: /^(?<song>.+?)\s+-\s+(?<artist>.+)$/,
	hasTimestamps: false,
};

export const tracklistParsers: TracklistParser[] = [
	defaultTracklistParser,
	{
		title: "Artist - Song",
		expression: /^(?<artist>.+?)\s+-\s+(?<song>.+)$/,
		hasTimestamps: false,
	},
];

export const parseTracklist = (text: string, parser: TracklistParser) => {
	const entries: ShowTracklistEntry[] = [];
	const errors: { line: number; message: string }[] = [];
	// shortcut: names containing a spaced hyphen are ambiguous; correct them in Manual.
	for (const [index, input] of text.split(/\r\n|\r|\n/).entries()) {
		const line = input.trim();
		if (line === "") continue;
		const match = parser.expression.exec(line);
		const artist = match?.groups?.artist?.trim();
		const song = match?.groups?.song?.trim();
		if (!artist || !song) {
			errors.push({ line: index + 1, message: `Expected ${parser.title}.` });
			continue;
		}
		entries.push({ artist, song, start_time: null });
	}
	return { entries, errors };
};

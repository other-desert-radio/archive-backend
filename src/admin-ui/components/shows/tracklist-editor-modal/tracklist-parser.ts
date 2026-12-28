import type { ShowTracklistEntry } from "../../../../db/types.js";

export type TracklistParser = {
	title: string;
	expression: (divider: string) => RegExp;
	hasTimestamps: boolean;
};

export const defaultTracklistDivider = "-";

export const defaultTracklistParser: TracklistParser = {
	title: "##. Song - Artist",
	expression: (divider) =>
		new RegExp(`^(?:\\d+\\.?\\s+)?(?<song>.+?)${divider}(?<artist>.+)$`),
	hasTimestamps: false,
};

export const tracklistParsers: TracklistParser[] = [
	defaultTracklistParser,
	{
		title: "Song - Artist",
		expression: (divider) =>
			new RegExp(`^(?<song>.+?)${divider}(?<artist>.+)$`),
		hasTimestamps: false,
	},
	{
		title: "Artist - Song",
		expression: (divider) =>
			new RegExp(`^(?<artist>.+?)${divider}(?<song>.+)$`),
		hasTimestamps: false,
	},
];

export const parseTracklist = (
	text: string,
	parser: TracklistParser,
	divider = defaultTracklistDivider,
) => {
	const entries: ShowTracklistEntry[] = [];
	const errors: { line: number; message: string }[] = [];
	const expression =
		divider === ""
			? undefined
			: parser.expression(divider.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	// shortcut: names containing the divider are ambiguous; choose another divider or correct them in Manual.
	for (const [index, input] of text.split(/\r\n|\r|\n/).entries()) {
		const line = input.trim();
		if (line === "") continue;
		const match = expression?.exec(line);
		const artist = match?.groups?.artist?.trim();
		const song = match?.groups?.song?.trim();
		if (!artist || !song) {
			errors.push({
				line: index + 1,
				message:
					divider === ""
						? "Enter a divider."
						: `Expected ${parser.title.replace(" - ", () => divider)}.`,
			});
			continue;
		}
		entries.push({ artist, song, start_time: null });
	}
	return { entries, errors };
};

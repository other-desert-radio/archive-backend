import type { TagColorRules } from "./tag-color-rules.js";

const toHex = (channels: number[]): string =>
	`#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

/**
 * Recover HSL and HSV brightness from integer RGB channels (0–255), then check
 * inclusive rule bounds. Quantization can move a sampled HSL color outside its
 * limits, so acceptance must use the actual color that will be stored.
 */
const matchesRules = (
	red: number,
	green: number,
	blue: number,
	rules: TagColorRules,
): boolean => {
	const maximum = Math.max(red, green, blue) / 255;
	const minimum = Math.min(red, green, blue) / 255;
	const lightness = (maximum + minimum) / 2;
	const delta = maximum - minimum;
	const saturation =
		delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
	if (
		lightness * 100 < rules.lightness_min ||
		lightness * 100 > rules.lightness_max ||
		saturation * 100 < rules.saturation_min ||
		saturation * 100 > rules.saturation_max ||
		maximum * 100 < rules.brightness_min ||
		maximum * 100 > rules.brightness_max
	)
		return false;
	// Achromatic colors have no hue; use zero consistently.
	let hue = 0;
	if (delta !== 0) {
		if (maximum === red / 255) hue = ((green - blue) / 255 / delta) % 6;
		else if (maximum === green / 255) hue = (blue - red) / 255 / delta + 2;
		else hue = (red - green) / 255 / delta + 4;
		hue = (hue * 60 + 360) % 360;
	}
	return rules.hue_ranges.some(([start, end]) => hue >= start && hue <= end);
};

/**
 *
 * this is AI generated. basically, we have rules that clamp how a tag color can be generated.
 * this converts those rules into hex strings
 *
 *
 *
 * Generate a lowercase six-digit hex tag color without reading or saving settings.
 *
 * @param rules - Structurally validated TagColorRules: hue intervals in degrees,
 * percentages in 0–100. Call validateTagColorRules at untrusted input boundaries.
 * Omission preserves legacy random HSL defaults: hue [0, 360), saturation
 * [84, 96)%, and lightness [62, 77)% (before RGB rounding).
 * @returns A #rrggbb color satisfying all supplied bounds after RGB rounding.
 *
 * Try up to 256 samples, drawing hue by interval width and saturation uniformly.
 * For each sample, clamp preferred lightness to the interval that satisfies both
 * HSL lightness and HSV brightness. Return the first compliant rounded color;
 * this favors the preference for that sample, not a global closest-color search.
 * Zero-width hue intervals have no sampling weight when wider intervals exist.
 *
 * If sampling fails, synchronously search the finite RGB space for a compliant
 * color closest to preferred lightness. Ties keep the first color in ascending
 * RGB order. This fallback also covers zero-width intervals and quantization
 * edge cases; its worst case examines 256³ colors and can block the event loop.
 * @throws Error if no six-digit hex color can satisfy the supplied rules.
 */
export const generateTagColor = (rules?: TagColorRules): string => {
	if (rules === undefined)
		return hslToHex(
			Math.random() * 360,
			0.84 + Math.random() * 0.12,
			0.62 + Math.random() * 0.15,
		);
	const width = rules.hue_ranges.reduce(
		(sum, [start, end]) => sum + end - start,
		0,
	);
	for (let attempt = 0; attempt < 256; attempt++) {
		let position = Math.random() * width;
		let hue = rules.hue_ranges[0]?.[0] ?? 0;
		for (const [start, end] of rules.hue_ranges) {
			hue = start + Math.min(position, end - start);
			if (position <= end - start) break;
			position -= end - start;
		}
		const saturation =
			(rules.saturation_min +
				Math.random() * (rules.saturation_max - rules.saturation_min)) /
			100;
		const lightnessForBrightness = (brightness: number): number => {
			const value = brightness / 100;
			// Invert V = L + S * min(L, 1 - L), whose branches meet at L = 0.5.
			return value <= (1 + saturation) / 2
				? value / (1 + saturation)
				: (value - saturation) / (1 - saturation);
		};
		const minimum = Math.max(
			rules.lightness_min / 100,
			lightnessForBrightness(rules.brightness_min),
		);
		const maximum = Math.min(
			rules.lightness_max / 100,
			lightnessForBrightness(rules.brightness_max),
		);
		if (minimum > maximum) continue;
		const color = hslToHex(
			hue,
			saturation,
			Math.max(minimum, Math.min(maximum, rules.preferred_lightness / 100)),
		);
		const red = Number.parseInt(color.slice(1, 3), 16);
		const green = Number.parseInt(color.slice(3, 5), 16);
		const blue = Number.parseInt(color.slice(5, 7), 16);
		if (matchesRules(red, green, blue, rules)) return color;
	}
	// Exhaustive fallback distinguishes impossible hex constraints from unlucky sampling.
	let best: number[] | undefined;
	let distance = Number.POSITIVE_INFINITY;
	const minimumChannel = Math.ceil((rules.brightness_min * 255) / 100);
	const maximumChannel = Math.floor((rules.brightness_max * 255) / 100);
	for (let red = 0; red <= maximumChannel; red++) {
		for (let green = 0; green <= maximumChannel; green++) {
			for (let blue = 0; blue <= maximumChannel; blue++) {
				if (Math.max(red, green, blue) < minimumChannel) continue;
				const candidateDistance = Math.abs(
					((Math.max(red, green, blue) + Math.min(red, green, blue)) * 100) /
						510 -
						rules.preferred_lightness,
				);
				if (
					candidateDistance >= distance ||
					!matchesRules(red, green, blue, rules)
				)
					continue;
				best = [red, green, blue];
				distance = candidateDistance;
			}
		}
	}
	if (best !== undefined) return toHex(best);
	throw new Error("Color rules cannot produce a valid six-digit hex color");
};

/** Convert hue in [0, 360) and saturation/lightness in [0, 1] to rounded RGB hex. */
const hslToHex = (
	hue: number,
	saturation: number,
	lightness: number,
): string => {
	const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
	const secondary = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
	const offset = lightness - chroma / 2;

	const channels = (() => {
		switch (Math.floor(hue / 60)) {
			case 0:
				return [chroma, secondary, 0];
			case 1:
				return [secondary, chroma, 0];
			case 2:
				return [0, chroma, secondary];
			case 3:
				return [0, secondary, chroma];
			case 4:
				return [secondary, 0, chroma];
			default:
				return [chroma, 0, secondary];
		}
	})();

	return `#${channels
		.map((channel) =>
			Math.round((channel + offset) * 255)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
};

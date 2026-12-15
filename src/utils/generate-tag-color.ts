import {
	type TagColorRules,
	validateTagColorRuleShape,
} from "./tag-color-rules.js";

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

export type CompiledTagColors = {
	spans: {
		minimum: number;
		maximum: number;
		start: number;
		end: number;
		sector: number;
		through: number;
	}[];
	total: number;
};

const cache = new Map<string, CompiledTagColors | undefined>();
export const tagColorRulesKey = (rules: TagColorRules): string =>
	JSON.stringify([
		rules.hue_ranges,
		rules.saturation_min,
		rules.saturation_max,
		rules.lightness_min,
		rules.lightness_max,
		rules.preferred_lightness,
		rules.brightness_min,
		rules.brightness_max,
	]);
export const hasCachedTagColors = (key: string): boolean => cache.has(key);
export const cachedTagColors = (key: string) => cache.get(key);
export const cacheTagColors = (
	key: string,
	colors: CompiledTagColors | undefined,
): void => {
	cache.delete(key);
	if (cache.size >= 16) {
		const oldest = cache.keys().next().value;
		if (oldest !== undefined) cache.delete(oldest);
	}
	cache.set(key, colors);
};
const channels = (
	minimum: number,
	maximum: number,
	middle: number,
	sector: number,
): number[] => {
	switch (sector) {
		case 0:
			return [maximum, middle, minimum];
		case 1:
			return [middle, maximum, minimum];
		case 2:
			return [minimum, maximum, middle];
		case 3:
			return [minimum, middle, maximum];
		case 4:
			return [middle, minimum, maximum];
		default:
			return [maximum, minimum, middle];
	}
};
const matches = (
	minimum: number,
	maximum: number,
	middle: number,
	sector: number,
	rules: TagColorRules,
): boolean => {
	const rgb = channels(minimum, maximum, middle, sector);
	return matchesRules(rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, rules);
};

/** At most 32,896 extrema pairs × six sectors × eight intervals; no RGB-cube scan. */
export const compileTagColors = (rules: TagColorRules): CompiledTagColors => {
	validateTagColorRuleShape(rules);
	const result: CompiledTagColors = { spans: [], total: 0 };
	// Lightness depends only on the sum of the extrema. Visit nearest sums first.
	const target = (rules.preferred_lightness * 510) / 100;
	let below = Math.floor(target);
	let above = below + 1;
	const minBrightness = Math.ceil((rules.brightness_min * 255) / 100);
	const maxBrightness = Math.floor((rules.brightness_max * 255) / 100);
	let closest = Infinity;
	while (below >= 0 || above <= 510) {
		const sum =
			above > 510 || (below >= 0 && target - below <= above - target)
				? below--
				: above++;
		const distance = Math.abs(sum - target);
		if (distance > closest) break;
		const lightness = sum / 510;
		if (
			lightness * 100 < rules.lightness_min ||
			lightness * 100 > rules.lightness_max
		)
			continue;
		for (
			let maximum = Math.max(minBrightness, Math.ceil(sum / 2));
			maximum <= Math.min(maxBrightness, sum);
			maximum++
		) {
			const minimum = sum - maximum;
			const delta = maximum - minimum;
			const saturation = delta === 0 ? 0 : delta / Math.min(sum, 510 - sum);
			if (
				saturation * 100 < rules.saturation_min ||
				saturation * 100 > rules.saturation_max
			)
				continue;
			for (let sector = 0; sector < (delta === 0 ? 1 : 6); sector++) {
				for (const [low, high] of rules.hue_ranges) {
					const startHue = Math.max(low, sector * 60);
					const endHue = Math.min(high, (sector + 1) * 60);
					if (startHue > endHue) continue;
					const startFraction = startHue / 60 - sector;
					const endFraction = endHue / 60 - sector;
					let start = Math.ceil(
						minimum +
							delta * (sector % 2 === 0 ? startFraction : 1 - endFraction) -
							1e-9,
					);
					let end = Math.floor(
						minimum +
							delta * (sector % 2 === 0 ? endFraction : 1 - startFraction) +
							1e-9,
					);
					// Roundoff at hue boundaries must not admit a hex color outside the actual rules.
					if (start <= end && !matches(minimum, maximum, start, sector, rules))
						start++;
					if (start <= end && !matches(minimum, maximum, end, sector, rules))
						end--;
					if (start > end) continue;
					closest = distance;
					result.total += end - start + 1;
					result.spans.push({
						minimum,
						maximum,
						start,
						end,
						sector,
						through: result.total,
					});
				}
			}
		}
	}
	if (result.total === 0)
		throw new Error("Color rules cannot produce a valid six-digit hex color");
	return result;
};

/** Compile once, then sample a valid channel span nearest preferred lightness in O(log spans). */
export const generateTagColor = (rules?: TagColorRules): string => {
	if (rules === undefined)
		return hslToHex(
			Math.random() * 360,
			0.84 + Math.random() * 0.12,
			0.62 + Math.random() * 0.15,
		);
	const key = tagColorRulesKey(rules);
	let colors = cache.get(key);
	if (!colors) {
		if (cache.has(key))
			throw new Error("Color rules cannot produce a valid six-digit hex color");
		try {
			colors = compileTagColors(rules);
			cacheTagColors(key, colors);
		} catch (error) {
			cacheTagColors(key, undefined);
			throw error;
		}
	}
	return sampleCompiledTagColor(colors);
};

export const sampleCompiledTagColor = (colors: CompiledTagColors): string => {
	const position = Math.floor(Math.random() * colors.total);
	let low = 0;
	let high = colors.spans.length - 1;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if ((colors.spans[middle]?.through ?? 0) <= position) low = middle + 1;
		else high = middle;
	}
	const span = colors.spans[low];
	if (!span) throw new Error("Compiled color span is missing");
	const middle = span.end - (span.through - 1 - position);
	return toHex(channels(span.minimum, span.maximum, middle, span.sector));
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

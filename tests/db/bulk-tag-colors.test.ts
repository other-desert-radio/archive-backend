import { expect, test } from "bun:test";
import { colorRules } from "../../src/db/bulk-edit-tags.js";
import {
	compileTagColors,
	sampleCompiledTagColor,
} from "../../src/db/bulk-tag-colors.js";

// Independently recover HSL and HSV brightness from the persisted hex representation.
const measure = (hex: string) => {
	const [red = 0, green = 0, blue = 0] =
		hex
			.slice(1)
			.match(/../g)
			?.map((channel) => Number.parseInt(channel, 16) / 255) ?? [];
	const maximum = Math.max(red, green, blue);
	const minimum = Math.min(red, green, blue);
	const delta = maximum - minimum;
	const lightness = (maximum + minimum) / 2;
	const saturation =
		delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
	let hue = 0;
	if (delta !== 0) {
		if (maximum === red) hue = (green - blue) / delta;
		else if (maximum === green) hue = 2 + (blue - red) / delta;
		else hue = 4 + (red - green) / delta;
		hue = (hue * 60 + 360) % 360;
	}
	return {
		hue,
		saturation: saturation * 100,
		lightness: lightness * 100,
		brightness: maximum * 100,
	};
};

test("accepts the agreed guideline and generates compliant rounded hex colors", () => {
	const colors = compileTagColors(colorRules);
	for (let index = 0; index < colors.total; index++) {
		const hex = sampleCompiledTagColor(colors, index);
		expect(hex).toMatch(/^#[0-9a-f]{6}$/);
		const actual = measure(hex);
		expect(
			colorRules.hue_ranges.some(
				([start, end]) => actual.hue >= start && actual.hue <= end,
			),
		).toBe(true);
		expect(actual.saturation).toBeGreaterThanOrEqual(90);
		expect(actual.saturation).toBeLessThanOrEqual(100 + 1e-10);
		expect(actual.lightness).toBeGreaterThanOrEqual(50);
		expect(actual.lightness).toBeLessThanOrEqual(68);
		expect(actual.lightness).toBeCloseTo(67, 0);
		expect(actual.brightness).toBeGreaterThanOrEqual(95);
		expect(actual.brightness).toBeLessThanOrEqual(100);
	}
});

import { describe, expect, mock, test } from "bun:test";
import {
	generateTagColor,
	type TagColorRules,
	validateTagColorRules,
} from "../../src/utils/index.js";

const rules: TagColorRules = {
	hue_ranges: [
		[0, 52],
		[100, 359],
	],
	saturation_min: 90,
	saturation_max: 100,
	lightness_min: 50,
	lightness_max: 68,
	preferred_lightness: 67,
	brightness_min: 95,
	brightness_max: 100,
};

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

describe("tag color rules", () => {
	test("accepts the agreed guideline and generates compliant rounded hex colors", () => {
		expect(validateTagColorRules(rules)).toEqual(rules);
		for (let index = 0; index < 200; index++) {
			const hex = generateTagColor(rules);
			expect(hex).toMatch(/^#[0-9a-f]{6}$/);
			const actual = measure(hex);
			expect(actual.hue <= 52 || (actual.hue >= 100 && actual.hue <= 359)).toBe(
				true,
			);
			expect(actual.saturation).toBeGreaterThanOrEqual(90);
			expect(actual.saturation).toBeLessThanOrEqual(100 + 1e-10);
			expect(actual.lightness).toBeGreaterThanOrEqual(50);
			expect(actual.lightness).toBeLessThanOrEqual(68);
			expect(actual.lightness).toBeCloseTo(67, 0);
			expect(actual.brightness).toBeGreaterThanOrEqual(95);
			expect(actual.brightness).toBeLessThanOrEqual(100);
		}
	});

	test("rejects malformed, nonfinite, reversed, overlapping, and out-of-range rules", () => {
		for (const input of [
			null,
			{},
			{ ...rules, saturation_min: "90" },
			{ ...rules, saturation_min: Number.NaN },
			{ ...rules, saturation_max: Number.POSITIVE_INFINITY },
			{ ...rules, lightness_min: -1 },
			{ ...rules, brightness_max: 101 },
			{ ...rules, hue_ranges: [] },
			{ ...rules, hue_ranges: [[0, 360]] },
			{ ...rules, hue_ranges: [[20, 10]] },
			{
				...rules,
				hue_ranges: [
					[0, 50],
					[40, 60],
				],
			},
			{ ...rules, hue_ranges: [[0, 1, 2]] },
			{ ...rules, saturation_min: 100, saturation_max: 90 },
			{ ...rules, lightness_min: 68 },
			{ ...rules, brightness_min: 100, brightness_max: 95 },
			{ ...rules, preferred_lightness: 49 },
		])
			expect(() => validateTagColorRules(input)).toThrow();
	});

	test("rejects impossible combined limits including hex quantization", () => {
		expect(() =>
			validateTagColorRules({ ...rules, brightness_min: 0, brightness_max: 0 }),
		).toThrow("cannot produce");
		expect(() =>
			validateTagColorRules({
				...rules,
				brightness_min: 99.9,
				brightness_max: 99.9,
			}),
		).toThrow("cannot produce");
	});

	test("compiles narrow exact colors without rejection sampling", () => {
		const random = mock(() => 0.99);
		const original = Math.random;
		Math.random = random;
		try {
			const exact: TagColorRules = {
				...rules,
				hue_ranges: [[0, 0.2]],
				saturation_min: 100,
				saturation_max: 100,
				lightness_min: 50,
				lightness_max: 50,
				preferred_lightness: 50,
				brightness_min: 100,
				brightness_max: 100,
			};
			expect(generateTagColor(exact)).toBe("#ff0000");
			expect(random).toHaveBeenCalledTimes(1);
			expect(validateTagColorRules(exact)).toEqual(exact);
		} finally {
			Math.random = original;
		}
	});

	test("finds the closest representable lightness for a one-degree hue", () => {
		const narrow: TagColorRules = { ...rules, hue_ranges: [[1, 1]] };
		// Hue 1 requires a channel difference divisible by 60. Only 180 fits.
		for (let i = 0; i < 500; i++) {
			const actual = measure(generateTagColor({ ...narrow }));
			expect(actual.hue).toBeCloseTo(1, 10);
			expect(actual.lightness).toBeCloseTo((330 / 510) * 100, 10);
		}
	});

	test("uses nearest valid lightness when brightness prevents the preference", () => {
		const adjusted = {
			...rules,
			hue_ranges: [[0, 0]] as [number, number][],
			saturation_min: 100,
			saturation_max: 100,
			preferred_lightness: 50,
			brightness_min: 80,
			brightness_max: 80,
			lightness_min: 0,
			lightness_max: 100,
		};
		const actual = measure(generateTagColor(adjusted));
		expect(actual.brightness).toBe(80);
		expect(actual.lightness).toBe(40);
	});

	test("retains legacy defaults for callers without settings", () => {
		for (let index = 0; index < 20; index++) {
			const actual = measure(generateTagColor());
			expect(actual.saturation).toBeGreaterThan(83);
			expect(actual.saturation).toBeLessThan(97);
			expect(actual.lightness).toBeGreaterThan(61);
			expect(actual.lightness).toBeLessThan(78);
		}
	});
});

test("bounded solver agrees with exhaustive small RGB-space feasibility and nearest lightness", () => {
	for (const hue_ranges of [
		[[0, 359]],
		[[0, 0]],
		[[60, 60]],
		[[120, 180]],
		[[1, 1]],
	] as [number, number][][]) {
		const small: TagColorRules = {
			...rules,
			hue_ranges,
			saturation_min: 0,
			saturation_max: 100,
			lightness_min: 0,
			lightness_max: 100,
			preferred_lightness: 1,
			brightness_min: 0,
			brightness_max: (7 / 255) * 100,
		};
		let nearest = Infinity;
		for (let red = 0; red <= 7; red++)
			for (let green = 0; green <= 7; green++)
				for (let blue = 0; blue <= 7; blue++) {
					const actual = measure(
						`#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`,
					);
					if (
						hue_ranges.some(
							([low, high]) => actual.hue >= low && actual.hue <= high,
						)
					)
						nearest = Math.min(nearest, Math.abs(actual.lightness - 1));
				}
		if (nearest === Infinity)
			expect(() => generateTagColor(small)).toThrow("cannot produce");
		else
			expect(
				Math.abs(measure(generateTagColor(small)).lightness - 1),
			).toBeCloseTo(nearest, 10);
	}
});

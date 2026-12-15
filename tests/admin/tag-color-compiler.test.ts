import { expect, test } from "bun:test";
import {
	createTagColorGenerator,
	prepareTagColorRules,
} from "../../src/admin/routes/tags/compile-color-rules.js";
import { tagColorSettings } from "../fixtures/tag-color-settings.js";

test("exact hue compiles off-thread, deduplicates concurrent callers, and samples 1,000 colors cheaply", async () => {
	const rules = {
		...tagColorSettings,
		hue_ranges: [[1, 1]] as [number, number][],
	};
	let yielded = false;
	const timer = setTimeout(() => {
		yielded = true;
	}, 0);
	const started = performance.now();
	const generators = await Promise.all(
		Array.from({ length: 10 }, () => createTagColorGenerator(rules)),
	);
	clearTimeout(timer);
	expect(yielded).toBe(true);
	const compiledMs = performance.now() - started;
	const samplesStarted = performance.now();
	for (let index = 0; index < 1000; index++) {
		const hex = generators[index % generators.length]?.();
		expect(hex).toMatch(/^#[0-9a-f]{6}$/);
		const rgb =
			hex
				?.slice(1)
				.match(/../g)
				?.map((value) => Number.parseInt(value, 16)) ?? [];
		const [red = 0, green = 0, blue = 0] = rgb;
		const max = Math.max(...rgb),
			min = Math.min(...rgb);
		expect(((green - blue) / (max - min)) * 60).toBeCloseTo(1, 10);
		expect(red).toBe(max);
	}
	const samplingMs = performance.now() - samplesStarted;
	console.info(
		`Exact hue: cold worker ${compiledMs.toFixed(1)}ms; 1,000 generated colors with assertions ${samplingMs.toFixed(1)}ms`,
	);
	expect(samplingMs).toBeLessThan(1000);
});

test("compiler rejects impossible and oversized rules and recovers for subsequent requests", async () => {
	await expect(
		prepareTagColorRules({
			...tagColorSettings,
			brightness_min: 99.91,
			brightness_max: 99.91,
		}),
	).rejects.toThrow("cannot produce");
	await expect(
		prepareTagColorRules({
			...tagColorSettings,
			hue_ranges: Array.from({ length: 9 }, (_, i) => [i * 10, i * 10 + 1]),
		}),
	).rejects.toThrow("at most eight");
	const generator = await createTagColorGenerator({
		...tagColorSettings,
		hue_ranges: [[2, 2]],
	});
	expect(generator()).toMatch(/^#[0-9a-f]{6}$/);
});

test("unique cold work is queue-bounded without rejecting identical concurrent rules", async () => {
	const results = await Promise.allSettled(
		Array.from({ length: 9 }, (_, index) =>
			createTagColorGenerator({
				...tagColorSettings,
				hue_ranges: [[20 + index, 20 + index]],
			}),
		),
	);
	expect(
		results.filter((result) => result.status === "fulfilled"),
	).toHaveLength(8);
	const rejected = results.filter((result) => result.status === "rejected");
	expect(rejected).toHaveLength(1);
	expect(
		rejected[0]?.status === "rejected" ? rejected[0].reason.message : "",
	).toContain("busy");
});

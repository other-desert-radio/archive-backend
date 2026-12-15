import { isMatching, P } from "ts-pattern";
import { generateTagColor } from "./generate-tag-color.js";

const percentage = P.number.finite().between(0, 100);
const degree = P.number.finite().between(0, 359);

export const TagColorRulesPattern = {
	hue_ranges: P.array([degree, degree]),
	saturation_min: percentage,
	saturation_max: percentage,
	lightness_min: percentage,
	lightness_max: percentage,
	preferred_lightness: percentage,
	brightness_min: percentage,
	brightness_max: percentage,
} as const;

/** Percentages use 0–100; hue intervals use degrees. */
export type TagColorRules = P.infer<typeof TagColorRulesPattern>;

/** Validate untrusted rules, including whether their combined limits are feasible. */
export const validateTagColorRuleShape = (input: unknown): TagColorRules => {
	if (!isMatching(TagColorRulesPattern, input))
		throw new Error(
			"Color rules require finite percentages (0–100) and hue intervals (0–359)",
		);
	if (
		input.hue_ranges.length === 0 ||
		input.hue_ranges.length > 8 ||
		input.hue_ranges.some(
			([start, end], index) =>
				start > end ||
				input.hue_ranges
					.slice(0, index)
					.some(
						([otherStart, otherEnd]) => start <= otherEnd && end >= otherStart,
					),
		)
	)
		throw new Error(
			"Hue intervals must be nonempty (at most eight), ordered within each interval, and nonoverlapping",
		);
	if (
		input.saturation_min > input.saturation_max ||
		input.lightness_min > input.lightness_max ||
		input.brightness_min > input.brightness_max
	)
		throw new Error("Color rule minimums must not exceed maximums");
	if (
		input.preferred_lightness < input.lightness_min ||
		input.preferred_lightness > input.lightness_max
	)
		throw new Error(
			"Preferred lightness must be within the lightness interval",
		);
	return input;
};

/** Pure synchronous feasibility validation; server callers compile in a worker. */
export const validateTagColorRules = (input: unknown): TagColorRules => {
	const rules = validateTagColorRuleShape(input);
	generateTagColor(rules);
	return rules;
};

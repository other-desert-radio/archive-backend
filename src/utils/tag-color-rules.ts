/** Percentages use 0–100; hue intervals use degrees. */
export type TagColorRules = {
	hue_ranges: [number, number][];
	saturation_min: number;
	saturation_max: number;
	lightness_min: number;
	lightness_max: number;
	preferred_lightness: number;
	brightness_min: number;
	brightness_max: number;
};

/** Validate untrusted rules, including whether their combined limits are feasible. */
export const validateTagColorRules = (_input: unknown): TagColorRules => {
	throw new Error("Not implemented: validateTagColorRules");
};

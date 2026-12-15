import type { TagColorSettings } from "../../src/admin/routes/tags/tag-color-settings.js";

export const tagColorSettings: TagColorSettings = {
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
	updated_at: new Date("2026-12-15T00:00:00Z"),
};

export const tagColorSettingsQuery = (settings = tagColorSettings) => {
	const query = {
		select: () => query,
		where: () => query,
		executeTakeFirst: async () => settings,
	};
	return query;
};

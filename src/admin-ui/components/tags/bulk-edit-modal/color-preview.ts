/** Illustrate one channel at a fixed hue; tag previews enforce the complete ruleset. */
export const colorRuleGradient = (
	property: "saturation" | "lightness" | "brightness",
	hue: number,
	saturation: number,
	lightness: number,
): string => {
	const s = saturation / 100;
	const l = lightness / 100;
	const brightness = l + s * Math.min(l, 1 - l);
	const hsvSaturation =
		brightness === 0 ? 0 : (2 * (brightness - l)) / brightness;
	const colors = Array.from({ length: 11 }, (_, index) => {
		const value = index / 10;
		if (property === "saturation")
			return `hsl(${hue} ${index * 10}% ${lightness}%)`;
		if (property === "lightness")
			return `hsl(${hue} ${saturation}% ${index * 10}%)`;
		const nextLightness = value * (1 - hsvSaturation / 2);
		const nextSaturation =
			nextLightness === 0 || nextLightness === 1
				? 0
				: (value - nextLightness) / Math.min(nextLightness, 1 - nextLightness);
		return `hsl(${hue} ${nextSaturation * 100}% ${nextLightness * 100}%)`;
	});
	return `linear-gradient(to right, ${colors.join(", ")})`;
};

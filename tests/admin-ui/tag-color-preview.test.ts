import { expect, test } from "bun:test";
import { colorRuleGradient } from "../../src/admin-ui/components/tags/bulk-edit-modal/color-preview.js";

test("channel preview bars show saturation/lightness endpoints at a fixed hue", () => {
	const saturation = colorRuleGradient("saturation", 120, 90, 67);
	expect(saturation).toContain("hsl(120 0% 67%)");
	expect(saturation).toContain("hsl(120 100% 67%)");
	const lightness = colorRuleGradient("lightness", 120, 90, 67);
	expect(lightness).toContain("hsl(120 90% 0%)");
	expect(lightness).toContain("hsl(120 90% 100%)");
});
test("HSV brightness previews remain finite at black, white, and gray", () => {
	for (const saturation of [0, 90, 100])
		for (const lightness of [0, 50, 67, 100]) {
			const gradient = colorRuleGradient(
				"brightness",
				120,
				saturation,
				lightness,
			);
			expect(gradient).not.toContain("NaN");
			expect(gradient).not.toContain("Infinity");
			expect(gradient).toContain("hsl(120 0% 0%)");
		}
});

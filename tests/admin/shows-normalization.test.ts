import { describe, expect, test } from "bun:test";
import { normalizeCreateShowRequest } from "../../src/admin/routes/shows/normalize-create-show-request.js";

const validRequest = {
	title: " Night ",
	date: "2024-02-29",
	duration: 3600,
	url: " https://www.mixcloud.com/odr/show/ ",
	djs: [2, 2, 1],
	mixcloud_image_small: " https://example.com/small.jpg ",
	mixcloud_image_large: " https://example.com/large.jpg ",
};

describe("normalizeCreateShowRequest", () => {
	test("normalizes a date-only request at midnight UTC", () => {
		const normalized = normalizeCreateShowRequest({
			...validRequest,
			tags: [" Ambient ", "", "ambient", "Dance"],
		});
		expect(normalized).toMatchObject({
			title: "Night",
			date: new Date("2024-02-29T00:00:00.000Z"),
			url: "https://www.mixcloud.com/odr/show/",
			djs: [2, 1],
			mixcloud_image_small: "https://example.com/small.jpg",
			mixcloud_image_large: "https://example.com/large.jpg",
			tags: ["Ambient", "ambient", "Dance"],
		});
	});

	test("rejects invalid calendar dates, URLs, durations, and DJ IDs", () => {
		for (const request of [
			{ ...validRequest, date: "2024-02-30" },
			{ ...validRequest, date: "2024-02-29T00:00:00Z" },
			{ ...validRequest, date: "2023-02-29" },
			{ ...validRequest, url: "ftp://www.mixcloud.com/odr/show/" },
			{ ...validRequest, url: "https://example.com/odr/show/" },
			{ ...validRequest, url: "https://www.mixcloud.com/odr/" },
			{ ...validRequest, mixcloud_image_small: "" },
			{ ...validRequest, mixcloud_image_small: " " },
			{ ...validRequest, mixcloud_image_small: "relative-image.jpg" },
			{ ...validRequest, mixcloud_image_small: "ftp://example.test/image" },
			{ ...validRequest, mixcloud_image_large: "" },
			{ ...validRequest, mixcloud_image_large: " " },
			{ ...validRequest, mixcloud_image_large: "relative-image.jpg" },
			{ ...validRequest, mixcloud_image_large: "ftp://example.test/image" },
			{ ...validRequest, duration: 0 },
			{ ...validRequest, duration: 2_147_483_648 },
			{ ...validRequest, djs: [0] },
			{ ...validRequest, special_id: 0 },
			{ ...validRequest, special_id: 1.5 },
		]) {
			expect(() => normalizeCreateShowRequest(request)).toThrow(
				"Validation error",
			);
		}
	});
});

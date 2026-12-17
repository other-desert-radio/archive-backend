import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MixcloudSourceData } from "../../src/admin-ui/components/mixcloud/index.js";
import {
	buildImportTagRequests,
	initialImportValues,
	resolveImportDJs,
	resolveImportTags,
} from "../../src/admin-ui/components/mixcloud/onboarding-modal/import-show-form/import-show-utils.js";
import { buildShowFormRequest } from "../../src/admin-ui/components/shows/index.js";
import type { MixcloudImportAdminRow } from "../../src/admin-ui/loaders/mixcloud-imports.js";

const row: MixcloudImportAdminRow = {
	id: 7,
	key: "/source/",
	data_changed: false,
	djs: [],
	dj_names: [],
	tags: [],
	name: "Source",
	derived_title: "Suggested",
	derived_date: "2026-10-01T00:30:00+02:00",
	duration: 3661,
	url: "https://example.test/source",
	image_small: "https://example.test/small",
	image_large: "https://example.test/large",
};
test("import initialization uses suggestions, UTC dates, and complete source URLs", () => {
	expect(initialImportValues(row)).toMatchObject({
		title: "Suggested",
		date: "2026-09-30",
		duration: "1:01:01",
		url: row.url,
		mixcloud_image_small: row.image_small,
		mixcloud_image_large: row.image_large,
	});
	expect(
		initialImportValues({
			id: 8,
			key: "/missing/",
			data_changed: false,
			djs: [],
			dj_names: [],
			tags: [],
			name: "Fallback",
		}),
	).toMatchObject({
		title: "Fallback",
		date: "",
		duration: "",
		url: "",
		mixcloud_image_small: "",
		mixcloud_image_large: "",
	});
});
test("DJ names resolve only unique exact matches and deduplicate IDs", () => {
	expect(
		resolveImportDJs(
			[" Known ", "KNOWN", "Ambiguous", "Missing", " "],
			[
				{ id: 1, title: "known" },
				{ id: 2, title: "ambiguous" },
				{ id: 3, title: " Ambiguous " },
				{ id: 4, title: "Missing suffix" },
			],
		),
	).toEqual({ selected: [1], unmatched: ["Ambiguous", "Missing"] });
});

test("review initialization retains the linked title and Special alongside source metadata", () => {
	expect(
		initialImportValues({
			...row,
			show_id: 9,
			show_name: "Archive title",
			special_id: 3,
		}),
	).toMatchObject({
		special_id: 3,
		title: "Archive title",
		mixcloud_image_large: row.image_large,
	});
	expect(initialImportValues({ ...row, show_id: 9 }).special_id).toBeNull();
	expect(initialImportValues(row).special_id).toBeUndefined();
});
test("shared Show payload builder retains image variants, selected DJs and tag drafts", () => {
	expect(
		buildShowFormRequest({
			...initialImportValues(row),
			selected: [1],
			tags: [{ title: "Ambient" }],
			tagDraft: "New",
		}),
	).toMatchObject({
		title: "Suggested",
		duration: 3661,
		mixcloud_image_small: row.image_small,
		mixcloud_image_large: row.image_large,
		djs: [1],
		tags: ["Ambient", "New"],
	});
	expect(() => buildShowFormRequest(initialImportValues(row))).toThrow(
		"Select at least one DJ",
	);
	expect(() =>
		buildShowFormRequest({
			...initialImportValues(row),
			selected: [1],
			mixcloud_image_large: "",
		}),
	).toThrow("Large image");
});
test("source section includes exactly the approved labels and renders missing values", () => {
	const markup = renderToStaticMarkup(
		<MixcloudSourceData
			row={{
				...row,
				created_time: "2026-10-01T02:03:04Z",
				parser_key: "hidden-parser",
				decoded_djs: ["hidden-dj"],
				imported_at: "hidden-date",
			}}
		/>,
	);
	expect(
		[...markup.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) => match[1]),
	).toEqual(["name", "created", "url", "duration", "mixcloud_tag_json"]);
	expect(markup).toContain("October 1, 2026 2:03 am");
	expect(markup).toContain("01:01:01");
	expect(markup).toContain("-");
	for (const hidden of [
		"image_small",
		"image_large",
		"derived_title",
		"hidden-parser",
		"hidden-dj",
		"hidden-date",
		"<dt>id</dt>",
		"<dt>key</dt>",
		"<dt>show_id</dt>",
	])
		expect(markup).not.toContain(hidden);
});

test("source URL links permit HTTP(S) and leave unsafe URLs as text", () => {
	expect(renderToStaticMarkup(<MixcloudSourceData row={row} />)).toContain(
		'href="https://example.test/source"',
	);
	expect(
		renderToStaticMarkup(
			<MixcloudSourceData row={{ ...row, url: "javascript:alert(1)" }} />,
		),
	).not.toContain("<a");
});

test("database names override source names and new tags default to lowercase in payloads", () => {
	const tags = resolveImportTags(
		["DATABASE Tag"],
		["/genres/ambient/", "/genres/new-genre/"],
		[{ title: "Ambient" }],
		[
			{ key: "/genres/ambient/", name: "AMBIENT" },
			{ key: "/genres/new-genre/", name: "MiXeD Genre" },
		],
	);
	expect(tags).toEqual([
		{ title: "DATABASE Tag" },
		{ title: "Ambient" },
		{ title: "mixed genre", mixcloud_key: "/genres/new-genre/" },
	]);
	expect(
		buildShowFormRequest({ ...initialImportValues(row), selected: [1], tags })
			.tags,
	).toEqual(["DATABASE Tag", "Ambient", "mixed genre"]);
	expect(() => resolveImportTags([], ["/genres/unknown/"], [])).toThrow(
		"Source tag names are missing",
	);
});

test("new selected source tags carry keys and URLs into tag creation", () => {
	const selected = {
		title: "MiXeD",
		mixcloud_key: "/genres/new/",
		mixcloud_url: "https://www.mixcloud.com/genres/new/",
	};
	expect(
		buildImportTagRequests(
			[selected, { title: "Ambient" }, { title: "Manual" }],
			[{ title: "Ambient" }],
		),
	).toEqual([selected]);
	expect(buildImportTagRequests([selected], [{ title: "MIXED" }])).toEqual([]);
	expect(buildImportTagRequests([], [])).toEqual([]);
	expect(() =>
		buildImportTagRequests(
			[{ title: "Old", mixcloud_key: "/genres/old/" }],
			[],
		),
	).toThrow("Source tag URLs are missing");
});

test("resolved new source tags retain metadata while archive matches use canonical names", () => {
	expect(
		resolveImportTags(
			[],
			["/new/", "/existing/"],
			[{ title: "Existing" }],
			[
				{ key: "/new/", name: "NEW", url: "https://www.mixcloud.com/new/" },
				{
					key: "/existing/",
					name: "EXISTING",
					url: "https://www.mixcloud.com/existing/",
				},
			],
		),
	).toEqual([
		{
			title: "new",
			mixcloud_key: "/new/",
			mixcloud_url: "https://www.mixcloud.com/new/",
		},
		{ title: "Existing" },
	]);
});

test("shared show requests accept a special alone, both, and explicit removal with DJs", () => {
	const fields = initialImportValues(row);
	expect(buildShowFormRequest({ ...fields, special_id: 7 })).toMatchObject({
		djs: [],
		special_id: 7,
	});
	expect(
		buildShowFormRequest({ ...fields, selected: [1], special_id: 7 }),
	).toMatchObject({ djs: [1], special_id: 7 });
	expect(
		buildShowFormRequest({ ...fields, selected: [1], special_id: null }),
	).toMatchObject({ djs: [1], special_id: null });
	expect(() => buildShowFormRequest({ ...fields, special_id: null })).toThrow(
		"Select at least one DJ or a special",
	);
});

test("manual casing overrides survive import request building", () => {
	const tags = resolveImportTags(
		[],
		["/new/"],
		[],
		[
			{
				key: "/new/",
				name: "PROVIDER Mixed",
				url: "https://www.mixcloud.com/new/",
			},
		],
	);
	expect(tags[0]?.title).toBe("provider mixed");
	const edited = tags.map((tag) => ({ ...tag, title: "User CHOICE" }));
	expect(buildImportTagRequests(edited, [])[0]?.title).toBe("User CHOICE");
	expect(
		buildShowFormRequest({
			...initialImportValues(row),
			selected: [1],
			tags: edited,
		}).tags,
	).toEqual(["User CHOICE"]);
});

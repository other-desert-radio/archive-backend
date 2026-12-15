import { expect, test } from "bun:test";
import {
	classifyMixcloudImport,
	isChangedMixcloudImport,
} from "../../src/utils/index.js";

const ready = {
	show_id: null,
	derived_title: "Show",
	derived_date: new Date("2020-04-06T00:00:00Z"),
	decoded_djs: ["Ethan"],
	parser_version: 1,
	parser_key: "common-comma-date",
	date_source: "title" as const,
};

test("only linked Shows with source changes need changed-data review", () => {
	expect(isChangedMixcloudImport({ show_id: 1, data_changed: true })).toBe(
		true,
	);
	expect(isChangedMixcloudImport({ show_id: 1, data_changed: false })).toBe(
		false,
	);
	for (const data_changed of [true, false]) {
		expect(isChangedMixcloudImport({ data_changed })).toBe(false);
		expect(isChangedMixcloudImport({ show_id: null, data_changed })).toBe(
			false,
		);
	}
});

test("changed-data review does not depend on parsing or pending-import exclusion", () => {
	const row = {
		show_id: 1,
		data_changed: true,
		excluded_from_import: true,
		decoded_djs_exist: false,
	};
	expect(isChangedMixcloudImport(row)).toBe(true);
	expect(classifyMixcloudImport(row)).toBeUndefined();
	const pending = { ...ready, data_changed: true };
	expect(classifyMixcloudImport(pending)).toBe("auto_parsed");
});

test("classifies complete pending suggestions, including JSON dates", () => {
	expect(classifyMixcloudImport(ready)).toBe("auto_parsed");
	expect(
		classifyMixcloudImport({ ...ready, derived_date: "2020-04-06T00:00:00Z" }),
	).toBe("auto_parsed");
	expect(classifyMixcloudImport({ ...ready, show_id: 1 })).toBeUndefined();
});
for (const incomplete of [
	{},
	{ ...ready, derived_title: "  " },
	{ ...ready, derived_date: null },
	{ ...ready, derived_date: "invalid" },
	{ ...ready, decoded_djs: [] },
	{ ...ready, decoded_djs_exist: false },
	{ ...ready, decoded_djs: ["Ethan", " "] },
	{ ...ready, parser_key: null },
	{ ...ready, parser_version: null },
	{ ...ready, date_source: "created_time" as const },
]) {
	test(`requires review for ${JSON.stringify(incomplete)}`, () => {
		expect(classifyMixcloudImport(incomplete)).toBe("unparsable");
	});
}

test("excludes marked sources regardless of readiness", () => {
	expect(
		classifyMixcloudImport({ ...ready, excluded_from_import: true }),
	).toBeUndefined();
	expect(
		classifyMixcloudImport({ excluded_from_import: true }),
	).toBeUndefined();
});

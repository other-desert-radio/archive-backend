import { expect, test } from "bun:test";
import { pendingMixcloudImports } from "../../src/admin-ui/components/mixcloud/index.js";
import type { MixcloudImportAdminRow } from "../../src/admin-ui/loaders/mixcloud-imports.js";

const ready = (id: number): MixcloudImportAdminRow => ({
	id,
	key: `/${id}/`,
	excluded_from_import: false,
	data_changed: false,
	djs: [],
	dj_names: [],
	tags: [],
	derived_title: "Show",
	derived_date: "2026-10-01",
	decoded_djs: ["DJ"],
	parser_version: 1,
	parser_key: "parser",
	date_source: "title",
});
test("queues each category in ID order, excludes imported rows, and preserves input order", () => {
	const rows = [
		ready(9),
		{ ...ready(3), date_source: "created_time" as const },
		ready(2),
		{ ...ready(1), show_id: 10 },
	];
	expect(
		pendingMixcloudImports(rows, "auto_parsed").map((row) => row.id),
	).toEqual([2, 9]);
	expect(
		pendingMixcloudImports(rows, "unparsable").map((row) => row.id),
	).toEqual([3]);
	expect(rows.map((row) => row.id)).toEqual([9, 3, 2, 1]);
	expect(pendingMixcloudImports([], "auto_parsed")).toEqual([]);
});

test("changed queue contains only linked flagged rows in ID order", () => {
	const rows = [
		{ ...ready(8), show_id: 80, data_changed: true },
		{
			...ready(2),
			show_id: 20,
			data_changed: true,
			excluded_from_import: true,
		},
		{ ...ready(3), data_changed: true },
		{ ...ready(4), show_id: 40 },
	];
	expect(
		pendingMixcloudImports(rows, "data_changed").map(({ id }) => id),
	).toEqual([2, 8]);
	expect(rows.map(({ id }) => id)).toEqual([8, 2, 3, 4]);
});

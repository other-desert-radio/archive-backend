import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import type { TagColorRules } from "./bulk-tag-color-rules.js";
import { compileTagColors, sampleCompiledTagColor } from "./bulk-tag-colors.js";

export const colorRules = {
	hue_ranges: [
		[0, 52],
		[120, 359],
	],
	saturation_min: 90,
	saturation_max: 100,
	lightness_min: 50,
	lightness_max: 68,
	preferred_lightness: 67,
	brightness_min: 95,
	brightness_max: 100,
} satisfies TagColorRules;

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			apply: { type: "boolean" },
			"include-reviewed": { type: "boolean" },
			help: { type: "boolean" },
		},
	});

	if (values.help) {
		console.log(
			"Usage: ./scripts/bulk-edit-tags [--apply] [--include-reviewed]",
		);
	} else {
		const colors = compileTagColors(colorRules);
		const { db } = await import("./db.js");
		try {
			const changes = await db
				.transaction()
				.setIsolationLevel("repeatable read")
				.setAccessMode(values.apply ? "read write" : "read only")
				.execute(async (transaction) => {
					let tags = transaction
						.selectFrom("tags")
						.select([
							"id",
							"title",
							"color",
							sql<string>`lower(title)`.as("lowercase_title"),
						])
						.orderBy("id");
					if (!values["include-reviewed"])
						tags = tags.where("reviewed", "=", false);

					const changes = (await tags.execute()).flatMap((tag) => {
						// Stable sampling keeps preview and apply aligned for the same tag IDs.
						const hash = createHash("sha256")
							.update(String(tag.id))
							.digest()
							.readUInt32BE();
						const title = tag.lowercase_title;
						const color = sampleCompiledTagColor(colors, hash % colors.total);
						if (title === tag.title && color === tag.color) return [];
						return [
							{
								id: tag.id,
								oldTitle: tag.title,
								oldColor: tag.color,
								title,
								color,
							},
						];
					});
					if (values.apply && changes.length > 0) {
						await sql`
							UPDATE tags
							SET title = changes.title, color = changes.color
							FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb)
								AS changes(id integer, title text, color text)
							WHERE tags.id = changes.id
						`.execute(transaction);
					}
					return changes;
				});
			console.table(changes);
			console.log(
				`${values.apply ? "Updated" : "Would update"} ${changes.length} tags.`,
			);
		} finally {
			await db.destroy();
		}
	}
}

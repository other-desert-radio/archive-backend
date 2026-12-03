/**
 * mixcloud_import (added column)
 * | Column               | Type    | Constraints / purpose                   |
 * | excluded_from_import | boolean | NOT NULL DEFAULT false; admin exclusion |
 * Existing rows remain eligible. Rollback drops saved exclusion choices.
 */
import type { Kysely } from "kysely";
export async function up(db: Kysely<unknown>): Promise<void> {
	await db.schema
		.alterTable("mixcloud_import")
		.addColumn("excluded_from_import", "boolean", (c) =>
			c.notNull().defaultTo(false),
		)
		.execute();
}
export async function down(db: Kysely<unknown>): Promise<void> {
	await db.schema
		.alterTable("mixcloud_import")
		.dropColumn("excluded_from_import")
		.execute();
}

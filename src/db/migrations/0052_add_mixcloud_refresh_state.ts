/**
 * mixcloud_refresh_state (new table)
 * | Column       | Type        | Constraints / purpose                       |
 * | id           | integer     | PRIMARY KEY; CHECK id = 1 (singleton)        |
 * | refreshed_at | timestamptz | NOT NULL; last completed Mixcloud refresh   |
 * Restores the recorded migration from the refresh-state branch unchanged.
 * Rollback drops the refresh timestamp.
 */
import { type Kysely, sql } from "kysely";
import type { Database } from "../types.js";

export async function up(db: Kysely<Database>): Promise<void> {
	await db.schema
		.createTable("mixcloud_refresh_state")
		.addColumn("id", "integer", (c) => c.primaryKey().check(sql`id = 1`))
		.addColumn("refreshed_at", "timestamptz", (c) => c.notNull())
		.execute();
}

export async function down(db: Kysely<Database>): Promise<void> {
	await db.schema.dropTable("mixcloud_refresh_state").execute();
}

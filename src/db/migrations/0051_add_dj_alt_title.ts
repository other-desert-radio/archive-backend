// Existing DJs start without an alternate title; rollback loses stored aliases.
import type { Kysely } from "kysely";
import type { Database } from "../types.js";

export async function up(db: Kysely<Database>): Promise<void> {
	await db.schema.alterTable("djs").addColumn("alt_title", "text").execute();
}

export async function down(db: Kysely<Database>): Promise<void> {
	await db.schema.alterTable("djs").dropColumn("alt_title").execute();
}

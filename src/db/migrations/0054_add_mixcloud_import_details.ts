/*
 * mixcloud_import (added columns)
 * ┌────────────────────┬───────┬─────────────────────────────────────────────┐
 * │ Column / change    │ Type  │ Constraints / purpose                       │
 * ├────────────────────┼───────┼─────────────────────────────────────────────┤
 * │ remote_description │ text  │ Nullable, latest observed description       │
 * │ remote_tracklist   │ jsonb │ Nullable, latest observed ordered tracklist │
 * └────────────────────┴───────┴─────────────────────────────────────────────┘
 * Existing rows retain their data and start with NULL detail values.
 * Rollback drops both columns and loses the stored Mixcloud details.
 */
import type { Kysely } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
	await db.schema
		.alterTable("mixcloud_import")
		.addColumn("remote_description", "text")
		.addColumn("remote_tracklist", "jsonb")
		.execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
	await db.schema
		.alterTable("mixcloud_import")
		.dropColumn("remote_tracklist")
		.dropColumn("remote_description")
		.execute();
}

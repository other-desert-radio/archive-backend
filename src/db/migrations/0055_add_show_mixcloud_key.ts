/*
 * shows (added column)
 * ┌──────────────┬──────┬─────────────────────────────────────────────────┐
 * │ Column       │ Type │ Constraints / purpose                           │
 * ├──────────────┼──────┼─────────────────────────────────────────────────┤
 * │ mixcloud_key │ text │ NOT NULL, stored key derived from the Show URL  │
 * └──────────────┴──────┴─────────────────────────────────────────────────┘
 * Existing Show URLs generate their keys when the column is added.
 * URLs without a Mixcloud cloudcast path prevent the migration from applying.
 * Rollback drops the generated column and preserves the source URLs.
 */
import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
	await sql`
		ALTER TABLE shows ADD COLUMN mixcloud_key text
		GENERATED ALWAYS AS (
			substring(
				btrim(url) FROM
				$url$(?i)^https?://(?:www[.])?mixcloud[.]com(/[A-Za-z0-9_-]+/(?:[A-Za-z0-9_-]|%[89A-F][0-9A-F])+)/?(?:[?#][^[:space:]]*)?$$url$
			) || '/'
		) STORED NOT NULL
	`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
	await db.schema.alterTable("shows").dropColumn("mixcloud_key").execute();
}

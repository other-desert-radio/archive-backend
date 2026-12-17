import { P } from "ts-pattern";
import { isShowTracklistEntry } from "./show-tracklist.js";

/** Source values seen by the reviewer, excluding mutable archive relationships. */
export const MixcloudReviewSourcePattern = {
	key: P.string,
	show_id: P.number.int().positive(),
	url: P.optional(P.string),
	name: P.optional(P.string),
	remote_description: P.optional(P.string),
	remote_tracklist: P.optional(P.array(P.when(isShowTracklistEntry))),
	created_time: P.optional(P.string),
	duration: P.optional(P.number),
	image_small: P.optional(P.string),
	image_large: P.optional(P.string),
	mixcloud_tags: P.optional(
		P.array({ key: P.string, name: P.string, url: P.string }),
	),
	derived_title: P.optional(P.string),
	derived_date: P.optional(P.string),
	decoded_djs: P.optional(P.array(P.string)),
	parser_version: P.optional(P.number),
	parser_key: P.optional(P.string),
	date_source: P.optional(P.union("title", "created_time")),
} as const;

export type MixcloudReviewSource = P.infer<typeof MixcloudReviewSourcePattern>;

/** Canonical opening snapshot shared by the browser and the locked-row check. */
export const mixcloudReviewSource = (
	row: MixcloudReviewSource,
): MixcloudReviewSource => ({
	key: row.key,
	show_id: row.show_id,
	url: row.url,
	name: row.name,
	remote_description: row.remote_description,
	remote_tracklist: row.remote_tracklist,
	created_time: row.created_time,
	duration: row.duration,
	image_small: row.image_small,
	image_large: row.image_large,
	mixcloud_tags: row.mixcloud_tags,
	derived_title: row.derived_title,
	derived_date: row.derived_date,
	decoded_djs: row.decoded_djs,
	parser_version: row.parser_version,
	parser_key: row.parser_key,
	date_source: row.date_source,
});

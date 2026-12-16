import { P } from "ts-pattern";
import type { ShowTracklistEntry } from "../../../db/types.js";
import { CloudcastPattern } from "../../../mixcloud/index.js";
import { MixcloudReviewSourcePattern } from "../../../utils/index.js";

export {
	CloudcastPattern,
	type MixcloudCloudcast,
	type MixcloudPictures,
	PicturesPattern,
} from "../../../mixcloud/index.js";

import {
	type AdminShowsJSON,
	CreateShowRequestPattern,
} from "../shows/types.js";
import type { AdminApiReply } from "../types.js";

export const PagePattern = {
	data: P.array(CloudcastPattern),
	paging: P.optional({ next: P.optional(P.union(P.string, null)) }),
} as const;

export type MixcloudPage = P.infer<typeof PagePattern>;
export type MixcloudCloudcasts = Pick<MixcloudPage, "data">;

/** JSON contract for the authenticated, read-only Mixcloud import list. */
export type MixcloudImportAdminRow = {
	excluded_from_import: boolean;
	data_changed: boolean;
	id: number;
	key: string;
	url?: string;
	name?: string;
	remote_description?: string;
	remote_tracklist?: ShowTracklistEntry[];
	created_time?: string;
	derived_title?: string;
	derived_date?: string;
	decoded_djs_exist?: boolean;
	decoded_djs?: string[];
	parser_version?: number;
	parser_key?: string;
	date_source?: "title" | "created_time";
	image_small?: string;
	image_large?: string;
	show_id?: number;
	special_id?: number;
	imported_at?: string;
	show_name?: string;
	djs: number[];
	dj_names: string[];
	mixcloud_tags?: { key: string; name: string; url: string }[];
	duration?: number;
	tags: number[];
};
/** Temporary response contract for the Mixcloud refresh scaffold. */
export type RefreshMixcloudResponse = { status: "ok" };

/** Counts of pending source rows by import readiness. */
export type MixcloudImportStatus = {
	last_refreshed_at?: string;
	auto_parsed: number;
	unparsable: number;
	data_changed: number;
	missing_djs: string[];
};

export type RefreshMixcloudRoute = {
	Reply: AdminApiReply<RefreshMixcloudResponse>;
};

export type GetMixcloudImportStatusRoute = {
	Reply: AdminApiReply<MixcloudImportStatus>;
};

export type ListMixcloudImportsRoute = {
	Querystring: { id?: string };
	Reply: AdminApiReply<MixcloudImportAdminRow[]>;
};

export type ExcludeMixcloudImportRoute = {
	Body: { id: number; excluded_from_import: boolean };
	Reply: AdminApiReply<{ id: number; excluded_from_import: boolean }>;
};

export const ReviewMixcloudImportPattern = {
	id: P.number.int().positive(),
	action: "apply",
	source: MixcloudReviewSourcePattern,
	show: CreateShowRequestPattern,
} as const;
export type ReviewMixcloudImportRequest = P.infer<
	typeof ReviewMixcloudImportPattern
>;
export type ReviewMixcloudImportRoute = {
	Body: ReviewMixcloudImportRequest;
	Reply: AdminApiReply<{ id: number; show: AdminShowsJSON }> & {
		409: { error: string };
	};
};

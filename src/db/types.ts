import type { ColumnType, Generated } from "kysely";
import type {
	PublicationMode,
	PublicationOutcome,
	PublicationStage,
	PublicationTarget,
} from "../publication/types.js";

export type Database = {
	mixcloud_refresh_state: { id: number; refreshed_at: Date };
	mixcloud_connections: MixcloudConnectionsTable;
	mixcloud_oauth_attempts: MixcloudOAuthAttemptsTable;
	archive_dataset_versions: ArchiveDatasetVersionsTable;
	archive_publication_state: ArchivePublicationStateTable;
	archive_publication_jobs: ArchivePublicationJobsTable;
	archive_publication_logs: ArchivePublicationLogsTable;
	djs: DJsTable;
	shows: ShowsTable;
	specials: SpecialsTable;
	tags: TagsTable;
	tag_color_settings: TagColorSettingsTable;
	show_djs: ShowDJsTable;
	show_tags: ShowTagsTable;
	dj_tags: DjTagsTable;
	mixcloud_import: MixcloudImportTable;
	mixcloud_uploads: MixcloudUploadsTable;
	user: BetterAuthUserTable;
	session: BetterAuthSessionTable;
	account: BetterAuthAccountTable;
	verification: BetterAuthVerificationTable;
	rateLimit: BetterAuthRateLimitTable;
};

export type TagColorSettingsTable = {
	id: number;
	hue_ranges: ColumnType<[number, number][], string, string>;
	saturation_min: number;
	saturation_max: number;
	lightness_min: number;
	lightness_max: number;
	preferred_lightness: number;
	brightness_min: number;
	brightness_max: number;
	updated_at: Generated<Date>;
};

export type MixcloudConnectionsTable = {
	user_id: string;
	mixcloud_key: string;
	display_name: string;
	access_token_encrypted: string;
	createdAt: Generated<Date>;
	updated_at: Generated<Date>;
};

/** Successful provider uploads awaiting review; media bytes are never retained. */
export type MixcloudUploadsTable = {
	tracklist: ColumnType<ShowTracklistEntry[], string | undefined, string>;
	id: Generated<number>;
	createdAt: Generated<Date>;
	created_by: string | null;
	mixcloud_key: string;
	title: string;
	description: string | null;
	date: Date;
	djs: number[];
	special_id: number | null;
	mixcloud_title: string;
	tags: string[];
	mixcloud_data: ColumnType<
		Record<string, unknown> | null,
		string | null | undefined,
		string | null
	>;
	show_id: number | null;
};

export type MixcloudOAuthAttemptsTable = {
	state_hash: string;
	user_id: string;
	session_id: string;
	createdAt: Generated<Date>;
	expires_at: Date;
};

/** PostgreSQL bigint values are returned as decimal strings by pg. */
export type ArchivePublicationStateTable = {
	id: Generated<number>;
	revision: Generated<string>;
	published_revision: Generated<string>;
	published_target: Generated<PublicationTarget | null>;
};

export type ArchiveDatasetVersionsTable = {
	dataset: "shows" | "djs" | "tags" | "show_details" | "specials";
	version: number;
	updated_at: Date;
	content_hash: string;
};

export type ArchivePublicationJobsTable = {
	dataset_versions: ColumnType<
		import("./archive-versions.js").DatasetVersions | null,
		string | null | undefined,
		string | null
	>;
	id: string;
	requested_by: string;
	created_at: Generated<Date>;
	completed_at: Date | null;
	mode: Generated<PublicationMode>;
	repository: string | null;
	checkout_path: string;
	branch: string | null;
	retry_job_id: string | null;
	stage: Generated<PublicationStage>;
	outcome: Generated<"running" | PublicationOutcome>;
	revision: string | null;
	commit_id: string | null;
	error: string | null;
};

/** Sequence 0 is reserved for the truncation notice. */
export type ArchivePublicationLogsTable = {
	job_id: string;
	sequence: number;
	created_at: Generated<Date>;
	message: string;
};

export type MixcloudImportTable = {
	excluded_from_import: Generated<boolean>;
	data_changed: Generated<boolean>;
	id: Generated<number>;
	createdAt: Generated<Date>;
	key: string;
	mixcloud_tags: ColumnType<
		{ key: string; name: string; url: string }[] | null,
		string | null | undefined,
		{ key: string; name: string; url: string }[] | string | null
	>;
	url: string | null;
	name: string | null;
	created_time: Date | null;
	/** Show title extracted by the parser. */
	derived_title: string | null;
	/** Suggested show date, parsed from the title or taken from created_time. */
	derived_date: Date | null;
	/** Extracted, normalized DJ names; these are not archive DJ IDs. */
	decoded_djs: string[] | null;
	/** Version of the full parsing pipeline, including DJ and date normalization. */
	parser_version: number | null;
	/** Stable text identifier of the matcher that parsed the source title. */
	parser_key: string | null;
	/** Origin of the suggested date; created_time is Mixcloud's upload timestamp. */
	date_source: "title" | "created_time" | null;
	duration: number | null;
	image_small: string | null;
	image_large: string | null;
	show_id: number | null;
	imported_at: Date | null;
};

export type DJsTable = {
	alt_title: string | null;
	id: Generated<number>;
	createdAt: Generated<Date>;
	title: string;
	bio: string | null;
	image_small: Buffer | null;
	image_large: Buffer | null;
	socials: string | null;
	showTitle: string | null;
	showDescription: string | null;
};

/** Ordered Mixcloud-compatible tracks and chapters; null means an unknown offset. */
export type ShowTracklistEntry = (
	| { artist: string; song: string; chapter?: never }
	| { chapter: string; artist?: never; song?: never }
) & { start_time: number | null };

export type SpecialsTable = {
	description: string | null;
	id: Generated<number>;
	createdAt: Generated<Date>;
	title: string;
};

export type ShowsTable = {
	special_id: number | null;
	id: Generated<number>;
	createdAt: Generated<Date>;
	title: string;
	description: string | null;
	tracklist: ColumnType<ShowTracklistEntry[], string | undefined, string>;
	date: Date;
	duration: number;
	mixcloud_image_small: string;
	mixcloud_image_large: string;
	url: string;
};

export type TagsTable = {
	id: Generated<number>;
	createdAt: Generated<Date>;
	title: string;
	color: string;
	reviewed: boolean;
	mixcloud_key: string | null;
	mixcloud_url: string | null;
};

export type ShowDJsTable = {
	id: Generated<number>;
	createdAt: Generated<Date>;
	show_id: number;
	dj_id: number;
};

export type ShowTagsTable = {
	id: Generated<number>;
	createdAt: Generated<Date>;
	show_id: number;
	tag_id: number;
};

export type DjTagsTable = {
	id: Generated<number>;
	createdAt: Generated<Date>;
	dj_id: number;
	tag_id: number;
};

export type BetterAuthUserTable = {
	id: string;
	name: string;
	email: string;
	emailVerified: boolean;
	image: string | null;
	role: "admin" | "editor";
	mustChangePassword: boolean;
	banned: boolean;
	banReason: string | null;
	banExpires: Date | null;
	createdAt: Date;
	updatedAt: Date;
};

export type BetterAuthSessionTable = {
	id: string;
	expiresAt: Date;
	token: string;
	createdAt: Date;
	updatedAt: Date;
	impersonatedBy: string | null;
	ipAddress: string | null;
	userAgent: string | null;
	userId: string;
};

export type BetterAuthAccountTable = {
	id: string;
	accountId: string;
	providerId: string;
	userId: string;
	accessToken: string | null;
	refreshToken: string | null;
	idToken: string | null;
	accessTokenExpiresAt: Date | null;
	refreshTokenExpiresAt: Date | null;
	scope: string | null;
	password: string | null;
	createdAt: Date;
	updatedAt: Date;
};

export type BetterAuthVerificationTable = {
	id: string;
	identifier: string;
	value: string;
	expiresAt: Date;
	createdAt: Date;
	updatedAt: Date;
};

export type BetterAuthRateLimitTable = {
	id: string;
	key: string;
	count: number;
	lastRequest: number;
};

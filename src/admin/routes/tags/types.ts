import { P } from "ts-pattern";
import type { TagsJSON } from "../../../json-transformers/index.js";
import {
	type TagColorRules,
	TagColorRulesPattern,
} from "../../../utils/index.js";
import type { ValidateTagsResult } from "../../../utils/validate-tags.js";
import type { AdminApiReply, ErrorResponse } from "../types.js";
import type { CreatedTag } from "./tag-service.js";

export const RemoveTagRequestPattern = {
	id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
} as const;
export type RemoveTagRequest = P.infer<typeof RemoveTagRequestPattern>;
export type RemoveTagResponse = { id: number };
export type TagDeleteImpact = {
	tag: { id: number; title: string };
	shows: { id: number; title: string }[];
	djs: {
		id: number;
		title: string;
		assignment: "direct" | "inherited" | "both";
	}[];
};

export const CreateTagRequestPattern = {
	title: P.string.minLength(1),
	color: P.optional(P.string.regex(/^#[0-9a-fA-F]{6}$/)), // hex color pattern
	mixcloud_key: P.optional(P.string.minLength(1)),
	mixcloud_url: P.optional(P.string.minLength(1)),
} as const;

export type CreateTagRequest = P.infer<typeof CreateTagRequestPattern>;

export const CreateTagsRequestPattern = P.array(CreateTagRequestPattern);

export type CreateTagsRequest = P.infer<typeof CreateTagsRequestPattern>;

/** Full editing retains identity and replaces editable metadata. */
export const ModifyTagFullEditRequestPattern = {
	edit_type: "full_edit",
	id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
	title: P.string,
	color: P.string,
	mixcloud_key: P.optional(P.string),
	mixcloud_url: P.optional(P.string),
	reviewed: P.optional(undefined),
} as const;
export type ModifyTagFullEditRequest = P.infer<
	typeof ModifyTagFullEditRequestPattern
>;

/** Review updates change only review status. */
export const ModifyTagReviewRequestPattern = {
	edit_type: "review",
	id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
	reviewed: P.boolean,
	title: P.optional(undefined),
	color: P.optional(undefined),
	mixcloud_key: P.optional(undefined),
	mixcloud_url: P.optional(undefined),
} as const;
export type ModifyTagReviewRequest = P.infer<
	typeof ModifyTagReviewRequestPattern
>;
/** Partial edits preserve omitted metadata. */
export const ModifyTagPartialEditRequestPattern = {
	edit_type: "partial_edit",
	id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
	title: P.optional(P.string),
	color: P.optional(P.string),
	mixcloud_key: P.optional(P.string),
	mixcloud_url: P.optional(P.string),
	reviewed: P.optional(undefined),
} as const;
export type ModifyTagPartialEditRequest = P.infer<
	typeof ModifyTagPartialEditRequestPattern
>;

export const ModifyTagRequestPattern = P.union(
	ModifyTagFullEditRequestPattern,
	ModifyTagReviewRequestPattern,
	ModifyTagPartialEditRequestPattern,
);
export type ModifyTagRequest = P.infer<typeof ModifyTagRequestPattern>;

/** Existing title validation and Mixcloud key resolution share one endpoint. */
export const ValidateTagsRequestPattern = P.union(
	{ tags: P.array(P.string), mixcloud_keys: P.optional(undefined) },
	{ mixcloud_keys: P.array(P.string), tags: P.optional(undefined) },
);
export type ValidateTagsRequest = P.infer<typeof ValidateTagsRequestPattern>;
export type ResolveMixcloudTagsResponse = {
	valid: { key: string; tag: { id: number; title: string; color: string } }[];
	invalid: string[];
};

export type ListTagsRoute = { Reply: AdminApiReply<TagsJSON[]> };

export type ValidateTagsRoute = {
	Body: ValidateTagsRequest;
	Reply: AdminApiReply<ValidateTagsResult | ResolveMixcloudTagsResponse>;
};

export type CreateTagRoute = {
	Body: CreateTagRequest;
	Reply: AdminApiReply<CreatedTag>;
};

export type CreateTagsRoute = {
	Body: CreateTagsRequest;
	Reply: AdminApiReply<CreatedTag[]>;
};

export type ModifyTagRoute = {
	Body: ModifyTagRequest;
	Reply: AdminApiReply<TagsJSON>;
};

export type GetTagDeleteImpactRoute = {
	Params: { id: string };
	Reply: AdminApiReply<TagDeleteImpact>;
};

export type RemoveTagRoute = {
	Body: RemoveTagRequest;
	Reply: AdminApiReply<RemoveTagResponse>;
};

/** Supplying color_rules enables recoloring and saves those rules on apply. */
export const BulkTagEditRequestPattern = {
	exclude_reviewed: P.boolean,
	text_transform: P.union("none", "lowercase"),
	color_rules: P.optional(TagColorRulesPattern),
} as const;
export type BulkTagEditRequest = P.infer<typeof BulkTagEditRequestPattern>;

/** Wire timestamps are ISO strings; database timestamps remain Date values. */
export type TagColorSettingsResponse = TagColorRules & { updated_at: string };

export type BulkTagEditCounts = {
	total: number;
	eligible: number;
	excluded: number;
	changed: number;
};

/** Original tag values remain private to the server for conflict detection. */
export type BulkTagEditPreview = {
	preview_id: string;
	expires_at: string;
	saves_color_rules: boolean;
	counts: BulkTagEditCounts;
	tags: { after: TagsJSON; excluded: boolean }[];
};

export type ApplyBulkTagEditRequest = { preview_id: string };
export type ApplyBulkTagEditResponse = {
	tags: TagsJSON[];
	counts: BulkTagEditCounts;
	color_settings?: TagColorSettingsResponse;
};

type BulkTagEditReply<T> = {
	200: T;
	400: ErrorResponse;
	401: ErrorResponse;
	403: ErrorResponse;
	409: ErrorResponse;
	500: ErrorResponse;
};

export type GetTagColorSettingsRoute = {
	Reply: BulkTagEditReply<TagColorSettingsResponse>;
};
export type PreviewBulkTagEditRoute = {
	Body: unknown;
	Reply: BulkTagEditReply<BulkTagEditPreview>;
};
export type ApplyBulkTagEditRoute = {
	Body: unknown;
	Reply: BulkTagEditReply<ApplyBulkTagEditResponse>;
};

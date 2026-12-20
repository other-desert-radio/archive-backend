import { P } from "ts-pattern";
import type { TagsJSON } from "../../../json-transformers/index.js";
import type { ValidateTagsResult } from "../../../utils/validate-tags.js";
import type { AdminApiReply } from "../types.js";
import type { CreatedTag } from "./tag-service.js";
import type { TagSyncFailure } from "./tag-sync-types.js";

export const RemoveTagRequestPattern = P.union(
	{
		id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
		action: P.optional(undefined),
		retryToken: P.optional(P.string.minLength(1)),
	},
	{
		id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
		action: "delete_anyway",
		retryToken: P.optional(undefined),
	},
);
export type RemoveTagRequest = P.infer<typeof RemoveTagRequestPattern>;
export type RemoveTagResponse = { id: number };
export type TagDeletionNeedsAttentionResponse = {
	error: string;
	failures: TagSyncFailure[];
	retryToken: string;
};
export type RemoveTagRoute = {
	Body: RemoveTagRequest;
	Reply: AdminApiReply<RemoveTagResponse> & {
		409: TagDeletionNeedsAttentionResponse;
	};
};
export type TagDeleteImpact = {
	tag: { id: number; title: string };
	shows: {
		id: number;
		title: string;
		/** Linked import's cloudcast key; omitted for unlinked Shows. */
		mixcloud_key?: string;
	}[];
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

/** API scaffold: keep sync controls separate from the metadata stored in retry tokens. */
export const ModifyTagApiRequestPattern = P.union(
	P.intersection(
		P.union(
			ModifyTagFullEditRequestPattern,
			ModifyTagPartialEditRequestPattern,
		),
		P.union(
			{
				action: P.optional(undefined),
				retryToken: P.optional(P.string.minLength(1)),
			},
			{ action: "rename_anyway", retryToken: P.optional(undefined) },
		),
	),
	{
		...ModifyTagReviewRequestPattern,
		action: P.optional(undefined),
		retryToken: P.optional(undefined),
	},
);
export type ModifyTagApiRequest = P.infer<typeof ModifyTagApiRequestPattern>;

/** Failed remote updates leave the archive tag unchanged and return server-signed retry state. */
export type TagRenameNeedsAttentionResponse = {
	error: string;
	failures: TagSyncFailure[];
	retryToken: string;
};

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
	// Keep the existing live request contract until sync orchestration is implemented.
	Body: ModifyTagRequest;
	Reply: AdminApiReply<TagsJSON> & { 409: TagRenameNeedsAttentionResponse };
};

export type GetTagDeleteImpactRoute = {
	Params: { id: string };
	Reply: AdminApiReply<TagDeleteImpact>;
};

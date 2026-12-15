export type { CreatedTag, CreateTagInput } from "./tag-service.js";
export { createTag, createTags } from "./tag-service.js";
export { tagRoutes } from "./tags-routes.js";
export type {
	ApplyBulkTagEditRequest,
	ApplyBulkTagEditResponse,
	ApplyBulkTagEditRoute,
	BulkTagEditCounts,
	BulkTagEditPreview,
	BulkTagEditRequest,
	CreateTagRequest,
	CreateTagsRequest,
	GetTagColorSettingsRoute,
	ModifyTagFullEditRequest,
	ModifyTagPartialEditRequest,
	ModifyTagRequest,
	ModifyTagReviewRequest,
	PreviewBulkTagEditRoute,
	RemoveTagRequest,
	RemoveTagResponse,
	ResolveMixcloudTagsResponse,
	TagColorSettingsResponse,
	TagDeleteImpact,
	ValidateTagsRequest,
} from "./types.js";
export {
	BulkTagEditRequestPattern,
	CreateTagRequestPattern,
	CreateTagsRequestPattern,
	ModifyTagFullEditRequestPattern,
	ModifyTagPartialEditRequestPattern,
	ModifyTagRequestPattern,
	ModifyTagReviewRequestPattern,
	RemoveTagRequestPattern,
	ValidateTagsRequestPattern,
} from "./types.js";

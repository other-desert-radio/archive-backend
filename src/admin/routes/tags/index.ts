export type { CreatedTag, CreateTagInput } from "./tag-service.js";
export { createTag, createTags } from "./tag-service.js";
export { tagRoutes } from "./tags-routes.js";
export type {
	CreateTagRequest,
	CreateTagsRequest,
	ModifyTagApiRequest,
	ModifyTagFullEditRequest,
	ModifyTagPartialEditRequest,
	ModifyTagRequest,
	ModifyTagReviewRequest,
	RemoveTagRequest,
	RemoveTagResponse,
	ResolveMixcloudTagsResponse,
	TagDeleteImpact,
	TagDeletionNeedsAttentionResponse,
	TagRenameNeedsAttentionResponse,
	ValidateTagsRequest,
} from "./types.js";
export {
	CreateTagRequestPattern,
	CreateTagsRequestPattern,
	ModifyTagApiRequestPattern,
	ModifyTagFullEditRequestPattern,
	ModifyTagPartialEditRequestPattern,
	ModifyTagRequestPattern,
	ModifyTagReviewRequestPattern,
	RemoveTagRequestPattern,
	ValidateTagsRequestPattern,
} from "./types.js";

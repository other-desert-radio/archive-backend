import type {
	RemoveTagRequest,
	RemoveTagResponse,
	TagDeleteImpact,
	TagDeletionNeedsAttentionResponse,
} from "../../admin/routes/tags/index.js";
import { apiFetch } from "./api-fetch.js";
import { describeMutationFailure } from "./mutation-error.js";

export type TagDeletionResult =
	| { status: "deleted"; id: number }
	| ({ status: "needs_attention" } & TagDeletionNeedsAttentionResponse);

/** Parses success or validated 409 details; other failures retain HTTP/server context. */
export const readTagDeletionResponse = async (
	_response: Response,
): Promise<TagDeletionResult> => {
	throw new Error("Not implemented: readTagDeletionResponse");
};

export const loadTagDeleteImpact = async (
	id: number,
	fetcher: typeof fetch = apiFetch,
): Promise<TagDeleteImpact> => {
	const response = await fetcher(`/api/admin/tags/${id}/delete-impact`);
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Tag impact",
				"Please retry loading the impact.",
				"loaded",
			),
		);
	return (await response.json()) as TagDeleteImpact;
};

export const removeTag = async (
	request: RemoveTagRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<RemoveTagResponse> => {
	// TODO: Use readTagDeletionResponse and return TagDeletionResult with the dialog update.
	const response = await fetcher("/api/admin/remove-tag", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(request),
	});
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Tag",
				"Please try deleting the tag again.",
				"deleted",
			),
		);
	return (await response.json()) as RemoveTagResponse;
};

import type {
	ModifyTagRequest,
	TagRenameNeedsAttentionResponse,
} from "../../admin/routes/tags/index.js";
import { apiFetch } from "./api-fetch.js";
import { describeMutationFailure } from "./mutation-error.js";
import type { TagsAdminRow } from "./tags.js";

export type TagRenameResult =
	| { status: "saved"; tag: TagsAdminRow }
	| ({
			status: "needs_attention";
			retryAt: number;
	  } & TagRenameNeedsAttentionResponse);

/** Parses the API result so the edit modal can keep partial failures open for recovery.
 * No live callers until parsing and the modal's save/retry flow are implemented.
 */
export const readTagRenameResponse = async (
	_response: Response,
): Promise<TagRenameResult> => {
	// STEP 1: Validate a saved tag or the failed Show URLs and server-signed retry token from a 409.
	// STEP 2: Turn provider rate-limit delays into retryAt, following the deletion loader's behavior.
	// STEP 3: Preserve actionable server errors and HTTP status for other failures.
	throw new Error("Tag rename response parsing is not implemented");
};

export const modifyTag = async (
	request: ModifyTagRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<TagsAdminRow> => {
	const response = await fetcher("/api/admin/modify-tag", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(request),
	});
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Tag",
				"Please check the form and try again.",
				"saved",
			),
		);
	return (await response.json()) as TagsAdminRow;
};

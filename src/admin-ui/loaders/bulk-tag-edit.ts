import type {
	ApplyBulkTagEditResponse,
	BulkTagEditPreview,
	BulkTagEditRequest,
	TagColorSettingsResponse,
} from "../../admin/routes/tags/index.js";
import { apiFetch } from "./api-fetch.js";
import { describeMutationFailure } from "./mutation-error.js";

export class BulkTagEditSaveError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

export const loadTagColorSettings = async (
	fetcher: typeof fetch = apiFetch,
): Promise<TagColorSettingsResponse> => {
	const response = await fetcher("/api/admin/tags/color-settings");
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Color settings",
				"Try loading again.",
				"loaded",
			),
		);
	return response.json();
};
export const previewBulkTagEdit = async (
	request: BulkTagEditRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<BulkTagEditPreview> => {
	const response = await fetcher("/api/admin/tags/bulk-edit/preview", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(request),
	});
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Tag preview",
				"Check the rules and try again.",
				"prepared",
			),
		);
	return response.json();
};
export const applyBulkTagEdit = async (
	previewId: string,
	fetcher: typeof fetch = apiFetch,
): Promise<ApplyBulkTagEditResponse> => {
	const response = await fetcher("/api/admin/tags/bulk-edit/apply", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ preview_id: previewId }),
	});
	if (!response.ok)
		throw new BulkTagEditSaveError(
			response.status,
			await describeMutationFailure(
				response,
				"Tags",
				"Refresh the preview if it has expired or tags have changed.",
				"updated",
			),
		);
	return response.json();
};

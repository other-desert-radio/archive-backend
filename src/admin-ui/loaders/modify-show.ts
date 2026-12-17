import type {
	ConfirmShowMixcloudEditRequest,
	ConfirmShowMixcloudEditResponse,
	ModifyShowRequest,
	RetryShowMixcloudEditResponse,
} from "../../admin/routes/shows/index.js";
import { apiFetch } from "./api-fetch.js";
import { describeMutationFailure } from "./mutation-error.js";
import type { ShowsAdminRow } from "./shows.js";

export const modifyShow = async (
	request: ModifyShowRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<ShowsAdminRow> => {
	const response = await fetcher("/api/admin/modify-show", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(request),
	});
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Show",
				"Please check the form and try again.",
				"saved",
			),
		);
	return (await response.json()) as ShowsAdminRow;
};

export const confirmShowMixcloudEdit = async (
	request: ConfirmShowMixcloudEditRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<ConfirmShowMixcloudEditResponse> => {
	const response = await fetcher("/api/admin/shows/confirm-mixcloud-edit", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(request),
	});
	if (!response.ok) {
		throw new Error(
			await describeMutationFailure(
				response,
				"Show",
				"Please try again or save archive only.",
				"saved",
			),
		);
	}
	return await response.json();
};

export const retryShowMixcloudEdit = async (
	token: string,
	checkOnly = false,
	fetcher: typeof fetch = apiFetch,
): Promise<RetryShowMixcloudEditResponse> => {
	const response = await fetcher("/api/admin/shows/retry-mixcloud-edit", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ token, ...(checkOnly ? { checkOnly: true } : {}) }),
	});
	if (!response.ok) {
		throw new Error(
			await describeMutationFailure(
				response,
				"Mixcloud edit",
				"Reopen Edit Show and try again.",
				"retried",
			),
		);
	}
	return await response.json();
};

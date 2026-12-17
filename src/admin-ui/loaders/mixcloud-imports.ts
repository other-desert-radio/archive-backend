import type {
	MixcloudImportAdminRow,
	MixcloudImportStatus,
	RefreshMixcloudResponse,
	ReviewMixcloudImportRequest,
} from "../../admin/routes/mixcloud-imports/index.js";
import type { RefreshShowMixcloudResponse } from "../../admin/routes/shows/index.js";
import { apiFetch } from "./api-fetch.js";
import type { ShowsAdminRow } from "./shows.js";

export const refreshMixcloud = async (
	fetcher: typeof fetch = apiFetch,
): Promise<RefreshMixcloudResponse> => {
	const response = await fetcher("/api/admin/refresh-mixcloud", {
		method: "POST",
	}).catch((error: unknown) => {
		if (error instanceof Error && /credentials/i.test(error.message)) {
			throw new Error(
				"Your browser blocked the refresh because the page URL contains login credentials. Open the admin page without a username or password in the URL, sign in when prompted, and try again.",
			);
		}
		throw new Error(
			"The browser did not receive a response to the Mixcloud refresh request. The connection may have been interrupted or the browser may have blocked the request. Reload the page to check whether the refresh completed before trying again.",
		);
	});
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Mixcloud",
				"Please try again. If this continues, contact the administrator.",
				"refreshed",
			),
		);
	const result: unknown = await response.json().catch(() => {
		throw new Error(
			"The server returned an unreadable refresh response. Please try again.",
		);
	});
	if (!isMatching({ status: "ok" }, result))
		throw new Error(
			"Mixcloud returned an unexpected refresh response. Please try again.",
		);
	return { status: "ok" };
};

export type { MixcloudImportAdminRow } from "../../admin/routes/mixcloud-imports/index.js";
export const loadMixcloudImports = async (
	fetcher: typeof fetch = apiFetch,
): Promise<MixcloudImportAdminRow[]> => {
	const response = await fetcher("/api/admin/mixcloud-imports");
	if (!response.ok) throw new Error("Unable to load Mixcloud imports");
	return (await response.json()) as MixcloudImportAdminRow[];
};

import { isMatching, P } from "ts-pattern";
import { describeMutationFailure } from "./mutation-error.js";

export type { MixcloudImportStatus } from "../../admin/routes/mixcloud-imports/index.js";
export const loadMixcloudImportStatus = async (
	fetcher: typeof fetch = apiFetch,
): Promise<MixcloudImportStatus> => {
	const response = await fetcher("/api/admin/mixcloud-import/status");
	if (!response.ok) throw new Error("Unable to load Mixcloud import status");
	const value: unknown = await response.json();
	if (
		!isMatching(
			{
				last_refreshed_at: P.optional(P.string),
				auto_parsed: P.number.int().gte(0),
				unparsable: P.number.int().gte(0),
				data_changed: P.number.int().gte(0),
				missing_djs: P.array(P.string),
			},
			value,
		)
	)
		throw new Error("Invalid Mixcloud import status");
	if (
		value.last_refreshed_at !== undefined &&
		!Number.isFinite(Date.parse(value.last_refreshed_at))
	)
		throw new Error("Invalid Mixcloud import status");
	return {
		auto_parsed: value.auto_parsed,
		unparsable: value.unparsable,
		data_changed: value.data_changed,
		missing_djs: value.missing_djs,
		...(value.last_refreshed_at === undefined
			? {}
			: { last_refreshed_at: value.last_refreshed_at }),
	};
};

export const saveMixcloudImportExclusion = async (
	id: number,
): Promise<void> => {
	const response = await apiFetch("/api/admin/mixcloud-import/exclusion", {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ id, excluded_from_import: true }),
	});
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Mixcloud exclusion",
				"Please try again.",
				"saved",
			),
		);
};

export const reviewMixcloudImport = async (
	request: ReviewMixcloudImportRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<{ id: number; show: ShowsAdminRow }> => {
	const response = await fetcher("/api/admin/mixcloud-imports/review", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(request),
	});
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Mixcloud review",
				"Please try again.",
				"saved",
			),
		);
	return await response.json();
};

export const refreshShowMixcloud = async (
	id: number,
	signal?: AbortSignal,
): Promise<RefreshShowMixcloudResponse> => {
	const response = await apiFetch("/api/admin/shows/refresh-mixcloud", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ id }),
		...(signal === undefined ? {} : { signal }),
	});
	if (!response.ok) {
		throw new Error("Unable to refresh linked Mixcloud show");
	}
	return await response.json();
};

export const loadMixcloudImportForReview = async (
	id: number,
	signal: AbortSignal,
): Promise<MixcloudImportAdminRow> => {
	const response = await apiFetch(`/api/admin/mixcloud-imports?id=${id}`, {
		signal,
	});
	if (!response.ok) {
		throw new Error("Unable to load Mixcloud review");
	}
	const [row]: MixcloudImportAdminRow[] = await response.json();
	if (!row?.data_changed || row.show_id === undefined) {
		throw new Error("Mixcloud changes are no longer available for review");
	}
	return row;
};

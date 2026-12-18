import { isMatching, P } from "ts-pattern";
import type {
	PendingUpload,
	ReviewedUploadFields,
	UploadedShowReview,
} from "../../admin/routes/mixcloud/index.js";
import { ReviewedUploadFieldsPattern } from "../../admin/routes/mixcloud/types.js";
import {
	CloudcastKeyPattern,
	readCloudcastDetails,
	UploadedCloudcastPattern,
} from "../../mixcloud/cloudcast.js";
import { isShowTracklistEntry } from "../../utils/show-tracklist.js";
import { apiFetch } from "./api-fetch.js";
import { describeMutationFailure } from "./mutation-error.js";
import type { ShowsAdminRow } from "./shows.js";

export type { PendingUpload, ReviewedUploadFields, UploadedShowReview };

export const removePendingUpload = async (
	uploadId: number,
	fetcher: typeof fetch = apiFetch,
): Promise<void> => {
	const response = await fetcher(`/api/admin/mixcloud/uploads/${uploadId}`, {
		method: "DELETE",
	});
	if (!response.ok)
		throw new Error("Pending upload could not be removed. Try again.");
	const body: unknown = await response.json();
	if (!isMatching({ uploadId }, body))
		throw new Error(
			"The removal response could not be read. Refresh the list.",
		);
};

export const loadPendingUploads = async (
	fetcher: typeof fetch = apiFetch,
): Promise<PendingUpload[]> => {
	const response = await fetcher("/api/admin/mixcloud/uploads/pending");
	if (!response.ok) throw new Error("Pending uploads could not be loaded.");
	const body: unknown = await response.json();
	if (
		!isMatching(
			P.array({
				uploadId: P.number.int().positive(),
				title: P.string,
				date: P.string,
				key: CloudcastKeyPattern,
				url: P.string.startsWith("https://www.mixcloud.com/"),
			}),
			body,
		)
	)
		throw new Error("Pending uploads could not be read.");
	return body;
};

const timestamp = P.string.and(
	P.when(
		(value) => typeof value === "string" && Number.isFinite(Date.parse(value)),
	),
);

/** Existing upload ID → validated review data; never sends media or uploads again. */
export const prepareUploadedShow = async (
	uploadId: number,
	fetcher: typeof fetch = apiFetch,
): Promise<UploadedShowReview> => {
	let response: Response;
	try {
		response = await fetcher(
			`/api/admin/mixcloud/uploads/${uploadId}/prepare`,
			{ method: "POST" },
		);
	} catch {
		throw new Error(
			"Uploaded to Mixcloud, but we were unable to fetch the show.",
		);
	}
	if (!response.ok) {
		const body: unknown = await response.json().catch(() => undefined);
		const message = isMatching({ error: P.string.minLength(1) }, body)
			? body.error
			: "Uploaded to Mixcloud, but we were unable to fetch the show.";
		const status = `HTTP ${response.status}${response.statusText ? ` (${response.statusText})` : ""}`;
		throw new Error(`${message}\n\nStatus: ${status}`);
	}
	const result: unknown = await response.json().catch(() => undefined);
	if (
		!isMatching(
			{
				uploadId: P.number,
				editorial: ReviewedUploadFieldsPattern,
				tracklist: P.optional(P.array(P.when(isShowTracklistEntry))),
				mixcloud: UploadedCloudcastPattern,
			},
			result,
		) ||
		result.uploadId !== uploadId
	)
		throw new Error(
			"Mixcloud review data was unreadable. Retry loading details without uploading again.",
		);
	const { tracklist, ...review } = result;
	return {
		...review,
		mixcloud: readCloudcastDetails(review.mixcloud),
		...(tracklist === undefined ? {} : { tracklist }),
	};
};

/** Reviewed editorial fields → persisted Show; retries use the same upload ID. */
export const saveUploadedShow = async (
	uploadId: number,
	reviewed: ReviewedUploadFields,
	fetcher: typeof fetch = apiFetch,
): Promise<ShowsAdminRow> => {
	let response: Response;
	try {
		response = await fetcher(`/api/admin/mixcloud/uploads/${uploadId}/save`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(reviewed),
		});
	} catch {
		throw new Error(
			"Unable to confirm the archive save. Refetch from Unprocessed Shows; this will not upload to Mixcloud again.",
		);
	}
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Show",
				"Refetch from Unprocessed Shows without uploading again.",
				"saved",
			),
		);
	const result: unknown = await response.json().catch(() => undefined);
	if (
		!isMatching(
			{
				show: {
					id: P.number.int().positive(),
					title: P.string,
					description: P.optional(P.string),
					date: timestamp,
					createdAt: timestamp,
					duration: P.number.int().positive(),
					image: P.string,
					mixcloud_image_small: P.string,
					mixcloud_image_large: P.string,
					url: P.string,
					special: P.optional({
						id: P.number.int().positive(),
						title: P.string,
					}),
					djs: P.array(P.number),
					tags: P.array(P.number),
					tracklist: P.array(
						P.union(
							{
								artist: P.string,
								song: P.string,
								start_time: P.union(P.number.int().gte(0), null),
							},
							{
								chapter: P.string,
								start_time: P.union(P.number.int().gte(0), null),
							},
						),
					),
				},
			},
			result,
		)
	)
		throw new Error(
			"The archive save response was unreadable. Refetch from Unprocessed Shows; this will not upload to Mixcloud again.",
		);
	const { description, special, ...show } = result.show;
	return {
		...show,
		...(special === undefined ? {} : { special }),
		...(description === undefined ? {} : { description }),
	};
};

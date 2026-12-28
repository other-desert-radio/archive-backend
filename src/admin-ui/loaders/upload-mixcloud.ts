import { isMatching, P } from "ts-pattern";
import type { UploadedShowConfirmation } from "../../admin/routes/mixcloud/types.js";
import type { ShowTracklistEntry } from "../../db/types.js";
import { apiFetch } from "./api-fetch.js";

/** Posts audio directly to our server; browser credentials never include a provider token. */
export const uploadMixcloud = async (fields: {
	tracklist?: ShowTracklistEntry[];
	title: string;
	mixcloud_title: string;
	date: string;
	djs: number[];
	special_id?: number;
	tags: string[];
	mp3: File;
	image?: File;
	description?: string;
}): Promise<UploadedShowConfirmation> => {
	const body = new FormData();
	body.set("title", fields.title);
	body.set("mixcloud_title", fields.mixcloud_title);
	if (fields.description !== undefined)
		body.set("description", fields.description);
	body.set("date", fields.date);
	body.set("djs", JSON.stringify(fields.djs));
	if (fields.special_id !== undefined)
		body.set("special_id", String(fields.special_id));
	body.set("tags", JSON.stringify(fields.tags));
	if (fields.tracklist !== undefined)
		body.set("tracklist", JSON.stringify(fields.tracklist));
	body.set("mp3", fields.mp3);
	if (fields.image !== undefined) body.set("image", fields.image);
	const retryWarning =
		"The upload outcome is unknown. Check Mixcloud before retrying to avoid a duplicate upload.";
	let response: Response;
	try {
		response = await apiFetch("/api/admin/mixcloud/upload", {
			method: "POST",
			body,
		});
	} catch {
		throw new Error(
			`The archive could not receive the upload response. ${retryWarning}`,
		);
	}
	const result: unknown = await response.json().catch(() => undefined);
	if (isMatching({ success: false, uploaded: true, url: P.string }, result))
		throw new Error(
			`Uploaded to Mixcloud, but the pending show could not be saved. Do not upload again. Show: ${result.url}`,
		);
	if (isMatching({ success: false, source: "mixcloud" }, result)) {
		if (isMatching({ providerStatus: P.number.int() }, result)) {
			const rejected =
				result.providerStatus >= 400 && result.providerStatus < 500;
			const prefix = rejected
				? `Mixcloud rejected the upload (HTTP ${result.providerStatus})`
				: `Mixcloud upload returned HTTP ${result.providerStatus}`;
			const warning = rejected ? "" : ` ${retryWarning}`;
			if (isMatching({ failureStage: "response_body" }, result)) {
				throw new Error(
					`${prefix}. The response body could not be read. ${retryWarning}`,
				);
			}
			if (
				isMatching({ responseBody: P.string }, result) &&
				result.responseBody.length > 0
			) {
				throw new Error(`${prefix} — ${result.responseBody}${warning}`);
			}
			throw new Error(`${prefix}. The response body was empty.${warning}`);
		}
		throw new Error(
			`The archive received no HTTP response from Mixcloud. ${retryWarning}`,
		);
	}
	if (response.status === 403)
		throw new Error("Reconnect Mixcloud before uploading again.");
	if (response.status === 503) throw new Error("Mixcloud is not configured.");
	if (response.status === 429)
		throw new Error("Mixcloud rate limit reached. Wait before trying again.");
	if (response.status === 502 || response.status === 504)
		throw new Error(
			`The archive upload endpoint returned HTTP ${response.status}. No Mixcloud response details are available. ${retryWarning}`,
		);
	if (response.status === 413)
		throw new Error("The upload exceeds the allowed size or field limits.");
	if (
		!response.ok ||
		!isMatching(
			{
				success: true,
				uploadId: P.number.int().positive(),
				key: P.string,
				url: P.string,
			},
			result,
		)
	)
		throw new Error(
			response.ok
				? `The archive returned an invalid upload confirmation. ${retryWarning}`
				: "Upload failed. Check your MP3, image, title, date, and tags.",
		);
	return result;
};

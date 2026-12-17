import { openAsBlob } from "node:fs";
import { isMatching, P } from "ts-pattern";
import type { ShowTracklistEntry } from "../db/types.js";
import { CloudcastKeyPattern } from "./cloudcast.js";

export type MixcloudUpload = {
	tracklist?: ShowTracklistEntry[];
	title: string;
	tags: string[];
	path: string;
	imagePath?: string;
	description?: string;
};
export type MixcloudUploadResult = (
	| { success: true; statusCode: 200; key: string }
	| { success: false; statusCode: 403 | 429 | 502 | 504 }
) & {
	providerStatus?: number;
	failureStage?: "request" | "response_body";
	/** Full diagnostic response, with credentials removed before it leaves this module. */
	responseBody?: string;
};

/** One upload attempt; never retain token-bearing URLs or network errors. */
export const uploadToMixcloud = async (
	accessToken: string,
	upload: MixcloudUpload,
	fetcher: (url: URL, options: RequestInit) => Promise<Response> = fetch,
): Promise<MixcloudUploadResult> => {
	if (!accessToken.trim()) throw new Error("Mixcloud access token is required");
	const body = new FormData();
	body.set("name", upload.title);
	if (upload.description !== undefined)
		body.set("description", upload.description);
	upload.tags.forEach((tag, index) => {
		body.set(`tags-${index}-tag`, tag);
	});
	upload.tracklist?.forEach((entry, index) => {
		if (entry.chapter !== undefined) {
			body.set(`sections-${index}-chapter`, entry.chapter);
		} else {
			body.set(`sections-${index}-artist`, entry.artist);
			body.set(`sections-${index}-song`, entry.song);
		}
		if (entry.start_time !== null)
			body.set(`sections-${index}-start_time`, String(entry.start_time));
	});
	// Disk-backed Blob lets the runtime stream multipart audio without a whole-file buffer.
	body.set(
		"mp3",
		await openAsBlob(upload.path, { type: "audio/mpeg" }),
		"show.mp3",
	);
	if (upload.imagePath !== undefined)
		body.set(
			"picture",
			await openAsBlob(upload.imagePath, { type: "image/webp" }),
			"cover.webp",
		);
	const url = new URL("https://upload-api.mixcloud.com/");
	let providerStatus: number | undefined;
	try {
		const response = await fetcher(url, {
			method: "POST",
			headers: { Authorization: `Bearer ${accessToken}` },
			body,
			redirect: "error",
			signal: AbortSignal.timeout(30 * 60 * 1000),
		});
		providerStatus = response.status;
		const text = await response.text();
		// Redact token echoes even in non-JSON responses; keep the rest for API exploration.
		const responseBody = text
			.replace(
				/("(?:access_token|refresh_token|client_secret|authorization)"\s*:\s*)"(?:\\.|[^"\\])*"/gi,
				'$1"[REDACTED]"',
			)
			.replaceAll(accessToken, "[REDACTED]")
			.replaceAll(encodeURIComponent(accessToken), "[REDACTED]")
			.replace(
				/((?:access_token|refresh_token|client_secret|authorization)["']?\s*[:=]\s*["']?)[^"'\s&,}]+/gi,
				"$1[REDACTED]",
			);
		let result: unknown;
		try {
			result = JSON.parse(text);
		} catch {
			result = undefined;
		}
		const success =
			response.ok &&
			!isMatching({ error: P.nonNullable }, result) &&
			!isMatching({ result: { error: P.nonNullable } }, result) &&
			isMatching(
				{
					result: {
						success: true,
						key: CloudcastKeyPattern,
					},
				},
				result,
			);
		if (success && isMatching({ result: { key: P.string } }, result))
			return {
				success: true,
				statusCode: 200,
				key: result.result.key,
				providerStatus: response.status,
				responseBody,
			};
		return {
			success: false,
			providerStatus: response.status,
			responseBody,
			statusCode:
				response.status === 401 ||
				(response.status === 403 && !response.headers.has("retry-after"))
					? 403
					: response.status === 429 || response.headers.has("retry-after")
						? 429
						: 502,
		};
	} catch (error) {
		return {
			success: false,
			...(providerStatus === undefined ? {} : { providerStatus }),
			failureStage: providerStatus === undefined ? "request" : "response_body",
			statusCode: isMatching({ name: "TimeoutError" }, error) ? 504 : 502,
		};
	}
};

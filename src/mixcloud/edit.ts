import { isMatching, P } from "ts-pattern";
import type { ShowTracklistEntry } from "../db/types.js";
import { isShowTracklistEntry } from "../utils/show-tracklist.js";
import { CloudcastKeyPattern } from "./cloudcast.js";

export type MixcloudEdit = {
	title?: string;
	description?: string;
	tags?: readonly string[];
	tracklist?: readonly ShowTracklistEntry[];
};

export type MixcloudEditResult =
	| { success: true; key: string; providerStatus: number }
	| {
			success: false;
			reason:
				| "invalid_input"
				| "unsupported_clear"
				| "authorization_denied"
				| "missing_show"
				| "rate_limited"
				| "timeout"
				| "unexpected_response";
			providerStatus?: number | undefined;
			retryAfter?: string | undefined;
	  };

export const editMixcloudCloudcast = async (
	accessToken: string,
	key: string,
	{ title, description, tags, tracklist }: MixcloudEdit,
	fetcher: (url: URL, options: RequestInit) => Promise<Response>,
	timeoutMs: number,
): Promise<MixcloudEditResult> => {
	const nonblank = P.string.regex(/\S/);
	if (
		!isMatching(
			P.intersection(
				{
					accessToken: P.string.regex(/^\S+$/),
					key: CloudcastKeyPattern,
					title: P.optional(nonblank),
					tags: P.optional(
						P.intersection(P.array(nonblank), { length: P.number.lte(5) }),
					),
					tracklist: P.optional(P.array(P.when(isShowTracklistEntry))),
				},
				P.not({
					title: undefined,
					description: undefined,
					tags: undefined,
					tracklist: undefined,
				}),
			),
		)({ accessToken, key, title, description, tags, tracklist })
	) {
		return { success: false, reason: "invalid_input" };
	}

	// shortcut: reject clears until their encoding is confirmed on a designated cloudcast.
	if (description === "" || tags?.length === 0 || tracklist?.length === 0) {
		return { success: false, reason: "unsupported_clear" };
	}

	const body = new FormData();
	if (title !== undefined) body.set("name", title);
	if (description !== undefined) body.set("description", description);
	tags?.forEach((tag, index) => {
		body.set(`tags-${index}-tag`, tag);
	});
	tracklist?.forEach((entry, index) => {
		if (entry.chapter !== undefined) {
			body.set(`sections-${index}-chapter`, entry.chapter);
		} else {
			body.set(`sections-${index}-artist`, entry.artist);
			body.set(`sections-${index}-song`, entry.song);
		}
		if (entry.start_time !== null)
			body.set(`sections-${index}-start_time`, String(entry.start_time));
	});

	let providerStatus: number | undefined;
	try {
		const response = await fetcher(
			new URL(`/upload${key}edit/`, "https://api.mixcloud.com"),
			{
				method: "POST",
				headers: { Authorization: `Bearer ${accessToken}` },
				body,
				redirect: "error",
				signal: AbortSignal.timeout(timeoutMs),
			},
		);
		providerStatus = response.status;
		const data: unknown = await response.json().catch((error) => {
			if (error instanceof SyntaxError) {
				return undefined;
			}
			throw error;
		});
		const retryHeader = response.headers.get("retry-after");
		const retry = isMatching(
			{ error: { retry_after: P.number.int().gte(0) } },
			data,
		)
			? String(data.error.retry_after)
			: undefined;

		if (
			providerStatus === 429 ||
			(providerStatus === 403 && (retryHeader !== null || retry !== undefined))
		) {
			// Preserve delay seconds only. Arbitrary header text can echo credentials.
			const retryAfter =
				retryHeader && /^\d+$/.test(retryHeader) ? retryHeader : retry;
			return {
				success: false,
				reason: "rate_limited",
				providerStatus,
				retryAfter,
			};
		}
		if (providerStatus === 401 || providerStatus === 403) {
			return { success: false, reason: "authorization_denied", providerStatus };
		}
		if (providerStatus === 404) {
			return { success: false, reason: "missing_show", providerStatus };
		}
		if (
			response.ok &&
			!isMatching({ error: P.nonNullable }, data) &&
			!isMatching({ result: { error: P.nonNullable } }, data) &&
			isMatching({ result: { success: true, key } }, data)
		) {
			return { success: true, key, providerStatus };
		}
	} catch (error) {
		if (isMatching({ name: "TimeoutError" }, error)) {
			return { success: false, reason: "timeout", providerStatus };
		}
	}
	return { success: false, reason: "unexpected_response", providerStatus };
};

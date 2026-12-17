import { isMatching, match, P } from "ts-pattern";
import type { ShowTracklistEntry } from "../db/types.js";
import { isShowTracklistEntry } from "../utils/show-tracklist.js";
import { CloudcastKeyPattern } from "./cloudcast.js";

export type MixcloudEdit = {
	title?: string | undefined;
	description?: string | undefined;
	tags?: readonly string[] | undefined;
	tracklist?: readonly ShowTracklistEntry[] | undefined;
};

export type MixcloudEditResult = (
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
	  }
) & { response?: MixcloudEditResponse };

type MixcloudEditResponse = {
	contentType:
		| "application/json"
		| "text/html"
		| "text/plain"
		| "other"
		| "missing";
	validJson: boolean;
	hasResult: boolean;
	topLevelSuccess?: boolean;
	resultSuccess?: boolean;
	hasResultKey: boolean;
	resultKeyMatches: boolean;
	hasError: boolean;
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

	// shortcut: reject tracklist clears until their encoding is confirmed on a designated cloudcast.
	if (tracklist?.length === 0) {
		return { success: false, reason: "unsupported_clear" };
	}

	const body = new FormData();
	if (title !== undefined) body.set("name", title);
	if (description !== undefined) body.set("description", description);
	// An empty tag field sends an explicit replacement instead of omitting tags.
	if (tags?.length === 0) {
		body.set("tags-0-tag", "");
	}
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

		const contentType = response.headers
			.get("content-type")
			?.split(";", 1)[0]
			?.trim()
			.toLowerCase();
		const diagnostics: MixcloudEditResponse = {
			contentType: isMatching(
				P.union("application/json", "text/html", "text/plain"),
				contentType,
			)
				? contentType
				: contentType === undefined
					? "missing"
					: "other",
			validJson: data !== undefined,
			hasResult: isMatching({ result: P.nonNullable }, data),
			...(isMatching({ success: P.boolean }, data)
				? { topLevelSuccess: data.success }
				: {}),
			...(isMatching({ result: { success: P.boolean } }, data)
				? { resultSuccess: data.result.success }
				: {}),
			hasResultKey: isMatching({ result: { key: P.string } }, data),
			resultKeyMatches: isMatching({ result: { key } }, data),
			hasError:
				isMatching({ error: P.nonNullable }, data) ||
				isMatching({ result: { error: P.nonNullable } }, data),
		};

		const outcome = match({
			providerStatus,
			hasRetry: retryHeader !== null || retry !== undefined,
			ok: response.ok,
			data,
		})
			.returnType<MixcloudEditResult>()
			.with(
				{ providerStatus: 429 },
				{ providerStatus: 403, hasRetry: true },
				() => {
					// Preserve delay seconds only. Arbitrary header text can echo credentials.
					const retryAfter =
						retryHeader && /^\d+$/.test(retryHeader) ? retryHeader : retry;
					return {
						success: false,
						reason: "rate_limited",
						providerStatus,
						retryAfter,
					};
				},
			)
			.with({ providerStatus: P.union(401, 403) }, () => ({
				success: false,
				reason: "authorization_denied",
				providerStatus,
			}))
			.with({ providerStatus: 404 }, () => ({
				success: false,
				reason: "missing_show",
				providerStatus,
			}))
			.with(
				{
					ok: true,
					data: P.intersection(
						{ result: { success: true, key } },
						P.not({ error: P.nonNullable }),
						P.not({ result: { error: P.nonNullable } }),
					),
				},
				({ providerStatus }) => ({ success: true, key, providerStatus }),
			)
			.otherwise(() => ({
				success: false,
				reason: "unexpected_response",
				providerStatus,
			}));
		return { ...outcome, response: diagnostics };
	} catch (error) {
		if (isMatching({ name: "TimeoutError" }, error)) {
			return { success: false, reason: "timeout", providerStatus };
		}
	}
	return { success: false, reason: "unexpected_response", providerStatus };
};

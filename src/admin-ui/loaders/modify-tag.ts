import { isMatching, P } from "ts-pattern";
import type {
	ModifyTagApiRequest,
	TagRenameNeedsAttentionResponse,
} from "../../admin/routes/tags/index.js";
import { isHttpUrl } from "../../utils/index.js";
import { apiFetch } from "./api-fetch.js";
import { describeMutationFailure } from "./mutation-error.js";
import type { TagsAdminRow } from "./tags.js";

export type TagRenameResult =
	| { status: "saved"; tag: TagsAdminRow }
	| ({
			status: "needs_attention";
			retryAt: number;
	  } & TagRenameNeedsAttentionResponse);

const positiveId = P.number.int().between(1, Number.MAX_SAFE_INTEGER);
const savedTagPattern = {
	id: positiveId,
	title: P.string,
	color: P.string,
	reviewed: P.boolean,
	mixcloud_key: P.optional(P.string),
	mixcloud_url: P.optional(P.string),
};
const failurePattern = {
	showId: positiveId,
	title: P.string,
	url: P.string.and(
		P.when((value) => typeof value === "string" && isHttpUrl(value)),
	),
	reason: P.union(
		"failed",
		"unconfirmed",
		"stale",
		"pending",
		"unavailable",
		"rate_limited",
	),
	retryAfter: P.optional(P.string),
};

/** Parses the API result so the edit modal can keep partial failures open for recovery.
 * No live callers until the modal's save/retry flow is implemented.
 */
export const readTagRenameResponse = async (
	response: Response,
): Promise<TagRenameResult> => {
	// STEP 1: Validate a saved tag or the failed Show URLs and server-signed retry token from a 409.
	if (response.ok || response.status === 409) {
		const body: unknown = await response.json().catch(() => undefined);
		if (response.ok && isMatching(savedTagPattern, body)) {
			return {
				status: "saved",
				tag: {
					id: body.id,
					title: body.title,
					color: body.color,
					reviewed: body.reviewed,
					...(body.mixcloud_key === undefined
						? {}
						: { mixcloud_key: body.mixcloud_key }),
					...(body.mixcloud_url === undefined
						? {}
						: { mixcloud_url: body.mixcloud_url }),
				},
			};
		}
		if (
			response.status === 409 &&
			isMatching(
				{
					error: P.string,
					failures: P.array(failurePattern),
					retryToken: P.string.minLength(1),
				},
				body,
			)
		) {
			// STEP 2: Turn provider rate-limit delays into retryAt, following the deletion loader's behavior.
			const delay = Math.max(
				0,
				...body.failures.map(({ reason, retryAfter }) => {
					if (reason !== "rate_limited") {
						return 0;
					}
					const seconds =
						retryAfter !== undefined && /^\d+$/.test(retryAfter)
							? Number(retryAfter)
							: 60;
					return Number.isSafeInteger(seconds) ? seconds : 60;
				}),
			);
			return {
				status: "needs_attention",
				error: body.error,
				retryToken: body.retryToken,
				failures: body.failures.map(({ retryAfter, ...failure }) => ({
					...failure,
					...(retryAfter === undefined ? {} : { retryAfter }),
				})),
				retryAt: Date.now() + delay * 1000,
			};
		}
		throw new Error(
			`Tag rename returned an invalid response (HTTP ${response.status}). Reload the tag before retrying.`,
		);
	}
	// STEP 3: Preserve actionable server errors and HTTP status for other failures.
	throw new Error(
		await describeMutationFailure(
			response,
			"Tag",
			"Please check the form and try again.",
			"saved",
		),
	);
};

export const modifyTag = async (
	request: ModifyTagApiRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<TagsAdminRow> => {
	// Scaffold: switch to readTagRenameResponse once the modal can recover from partial results.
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

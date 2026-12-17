import { isMatching, P } from "ts-pattern";
import type {
	RemoveTagRequest,
	TagDeleteImpact,
	TagDeletionNeedsAttentionResponse,
} from "../../admin/routes/tags/index.js";
import { isHttpUrl } from "../../utils/index.js";
import { apiFetch } from "./api-fetch.js";
import { describeMutationFailure } from "./mutation-error.js";

export type TagDeletionResult =
	| { status: "deleted"; id: number }
	| ({
			status: "needs_attention";
			retryAt: number;
	  } & TagDeletionNeedsAttentionResponse);

const positiveId = P.number.int().between(1, Number.MAX_SAFE_INTEGER);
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

/** Parses success or validated 409 details; other failures retain HTTP/server context. */
export const readTagDeletionResponse = async (
	response: Response,
): Promise<TagDeletionResult> => {
	if (response.ok || response.status === 409) {
		const body: unknown = await response.json().catch(() => undefined);
		if (response.ok && isMatching({ id: positiveId }, body)) {
			return { status: "deleted", id: body.id };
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
			const delay = Math.max(
				0,
				...body.failures.map(({ reason, retryAfter }) => {
					if (reason !== "rate_limited") return 0;
					const seconds =
						retryAfter !== undefined && /^\d+$/.test(retryAfter)
							? Number(retryAfter)
							: 60;
					return Number.isSafeInteger(seconds) ? seconds : 60;
				}),
			);
			return {
				status: "needs_attention",
				...body,
				failures: body.failures.map(({ retryAfter, ...failure }) => ({
					...failure,
					...(retryAfter === undefined ? {} : { retryAfter }),
				})),
				retryAt: Date.now() + delay * 1000,
			};
		}
		throw new Error(
			`Tag deletion returned an invalid response (HTTP ${response.status}). Reload the impact before retrying.`,
		);
	}
	throw new Error(
		await describeMutationFailure(
			response,
			"Tag",
			"Please try deleting the tag again.",
			"deleted",
		),
	);
};

export const loadTagDeleteImpact = async (
	id: number,
	fetcher: typeof fetch = apiFetch,
): Promise<TagDeleteImpact> => {
	const response = await fetcher(`/api/admin/tags/${id}/delete-impact`);
	if (!response.ok)
		throw new Error(
			await describeMutationFailure(
				response,
				"Tag impact",
				"Please retry loading the impact.",
				"loaded",
			),
		);
	return (await response.json()) as TagDeleteImpact;
};

export const removeTag = async (
	request: RemoveTagRequest,
	fetcher: typeof fetch = apiFetch,
): Promise<TagDeletionResult> => {
	const response = await fetcher("/api/admin/remove-tag", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(request),
	});
	return readTagDeletionResponse(response);
};

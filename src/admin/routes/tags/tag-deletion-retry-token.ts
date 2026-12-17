import { createHmac, timingSafeEqual } from "node:crypto";
import { isMatching, P } from "ts-pattern";
import { CloudcastKeyPattern } from "../../../mixcloud/cloudcast.js";
import { isDatabaseId } from "../../../utils/index.js";

const RetryStatePattern = {
	userId: P.string.minLength(1),
	tag: {
		id: P.when(isDatabaseId),
		title: P.string,
		mixcloud_key: P.optional(P.string.minLength(1)),
	},
	confirmed: P.array({
		showId: P.when(isDatabaseId),
		cloudcastKey: CloudcastKeyPattern,
	}),
	expiresAt: P.number.int(),
} as const;
export type TagDeletionRetryState = P.infer<typeof RetryStatePattern>;

const signature = (body: string, secret: string) =>
	createHmac("sha256", secret)
		.update("archive:tag-deletion-retry:v1:")
		.update(body)
		.digest("base64url");

/** Signs user-bound successes for this tag identity; expires after 15 minutes. */
export const signTagDeletionRetry = ({
	state,
	secret,
}: {
	state: Omit<TagDeletionRetryState, "expiresAt">;
	secret: string;
}): string => {
	const payload: TagDeletionRetryState = {
		...state,
		expiresAt: Date.now() + 15 * 60_000,
	};
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
	return `${body}.${signature(body, secret)}`;
};

/** Validates signature and payload; the route checks owner, tag identity and expiry. */
export const readTagDeletionRetry = ({
	token,
	secret,
}: {
	token: string;
	secret: string;
}): TagDeletionRetryState | undefined => {
	const [body, mac, extra] = token.split(".", 3);
	if (!body || !mac || extra !== undefined) {
		return undefined;
	}
	const expected = Buffer.from(signature(body, secret));
	const received = Buffer.from(mac);
	if (
		received.length !== expected.length ||
		!timingSafeEqual(received, expected)
	) {
		return undefined;
	}
	try {
		const payload: unknown = JSON.parse(
			Buffer.from(body, "base64url").toString("utf8"),
		);
		return isMatching(RetryStatePattern, payload) ? payload : undefined;
	} catch {
		return undefined;
	}
};

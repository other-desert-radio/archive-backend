import { createHmac, timingSafeEqual } from "node:crypto";
import { isMatching, P } from "ts-pattern";
import { CloudcastKeyPattern } from "../../../mixcloud/cloudcast.js";
import { isDatabaseId } from "../../../utils/index.js";
import {
	ModifyTagFullEditRequestPattern,
	ModifyTagPartialEditRequestPattern,
} from "./types.js";

const RetryStatePattern = {
	userId: P.string.minLength(1),
	/** Keep the old identity: the local tag is unchanged while remote failures remain. */
	tag: {
		id: P.when(isDatabaseId),
		title: P.string,
		mixcloud_key: P.optional(P.string.minLength(1)),
	},
	/** Bind successes to the complete proposed edit, including full/partial omission semantics. */
	edit: P.union(
		ModifyTagFullEditRequestPattern,
		ModifyTagPartialEditRequestPattern,
	),
	confirmed: P.array({
		showId: P.when(isDatabaseId),
		cloudcastKey: CloudcastKeyPattern,
		renamedTag: P.optional({
			key: P.string.minLength(1),
			url: P.string.minLength(1),
		}),
	}),
	expiresAt: P.number.int(),
} as const;
export type TagRenameRetryState = P.infer<typeof RetryStatePattern>;

const signature = (body: string, secret: string) =>
	createHmac("sha256", secret)
		.update("archive:tag-rename-retry:v1:")
		.update(body)
		.digest("base64url");

/** Signs editor-bound successes for the old tag identity and proposed edit.
 * The route supplies the validated edit; tokens expire after 15 minutes.
 */
export const signTagRenameRetry = ({
	state,
	secret,
}: {
	state: Omit<TagRenameRetryState, "expiresAt">;
	secret: string;
}): string => {
	// STEP 1: Add expiry to the editor, old tag identity, proposed edit, and confirmed Show links.
	const payload: TagRenameRetryState = {
		...state,
		expiresAt: Date.now() + 15 * 60_000,
	};
	// STEP 2: Sign the serialized payload using the rename-specific token purpose.
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
	return `${body}.${signature(body, secret)}`;
};

/** Verifies the signature and payload shape without trusting browser-supplied successes.
 * The route checks owner, expiry, current tag identity, and the normalized proposed edit before reuse.
 */
export const readTagRenameRetry = ({
	token,
	secret,
}: {
	token: string;
	secret: string;
}): TagRenameRetryState | undefined => {
	// STEP 1: Verify the token signature using the rename-specific token purpose.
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
	// STEP 2: Parse and validate the payload before returning retry state.
	try {
		const payload: unknown = JSON.parse(
			Buffer.from(body, "base64url").toString("utf8"),
		);
		if (
			!isMatching(RetryStatePattern, payload) ||
			payload.edit.id !== payload.tag.id
		) {
			return undefined;
		}
		return payload;
	} catch {
		return undefined;
	}
};

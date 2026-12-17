import { createHmac, timingSafeEqual } from "node:crypto";
import { isMatching, P } from "ts-pattern";
import { CloudcastKeyPattern } from "../../../mixcloud/cloudcast.js";
import { isDatabaseId } from "../../../utils/index.js";
import { isShowTracklistEntry } from "../../../utils/show-tracklist.js";
import { MixcloudObservedFieldsPattern } from "./types.js";

const RetryPayloadPattern = {
	userId: P.string.minLength(1),
	showId: P.when(isDatabaseId),
	importId: P.when(isDatabaseId),
	key: CloudcastKeyPattern,
	revision: P.string.regex(/^\d+$/),
	expiresAt: P.number.int(),
	observed: MixcloudObservedFieldsPattern,
	edit: {
		title: P.optional(P.string),
		description: P.optional(P.string),
		tags: P.optional(P.array(P.string)),
		tracklist: P.optional(P.array(P.when(isShowTracklistEntry))),
	},
} as const;

type RetryPayload = P.infer<typeof RetryPayloadPattern>;
export type ConfirmedShowMixcloudEdit = Omit<
	RetryPayload,
	"userId" | "expiresAt"
>;

const signature = (body: string, secret: string) =>
	createHmac("sha256", secret)
		.update("archive:mixcloud-show-edit-retry:v1:")
		.update(body)
		.digest("base64url");

export const signShowMixcloudRetry = (
	edit: ConfirmedShowMixcloudEdit,
	userId: string,
	secret: string,
) => {
	const expiresAt = Date.now() + 15 * 60_000;
	const payload: RetryPayload = { ...edit, userId, expiresAt };
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
	return `${body}.${signature(body, secret)}`;
};

export const readShowMixcloudRetry = (token: string, secret: string) => {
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
		return isMatching(RetryPayloadPattern, payload) ? payload : undefined;
	} catch {
		return undefined;
	}
};

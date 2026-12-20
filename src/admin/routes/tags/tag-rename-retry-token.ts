import { P } from "ts-pattern";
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
	}),
	expiresAt: P.number.int(),
} as const;
export type TagRenameRetryState = P.infer<typeof RetryStatePattern>;

/** Signs editor-bound successes for the old tag identity and proposed edit.
 * The route supplies the validated edit; tokens expire after 15 minutes.
 */
export const signTagRenameRetry = (_params: {
	state: Omit<TagRenameRetryState, "expiresAt">;
	secret: string;
}): string => {
	// STEP 1: Add expiry to the editor, old tag identity, proposed edit, and confirmed Show links.
	// STEP 2: Sign the serialized payload using the rename-specific token purpose.
	throw new Error("Tag rename retry signing is not implemented");
};

/** Verifies the signature and payload shape without trusting browser-supplied successes.
 * The route checks owner, expiry, current tag identity, and the normalized proposed edit before reuse.
 */
export const readTagRenameRetry = (_params: {
	token: string;
	secret: string;
}): TagRenameRetryState | undefined => {
	// STEP 1: Verify the token signature using the rename-specific token purpose.
	// STEP 2: Parse and validate the payload before returning retry state.
	throw new Error("Tag rename retry reading is not implemented");
};

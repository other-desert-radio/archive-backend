import { P } from "ts-pattern";
import type { ShowTracklistEntry } from "../../../db/types.js";
import type { ShowsJSON } from "../../../json-transformers/index.js";
import { isDatabaseId } from "../../../utils/index.js";
import { isShowTracklistEntry } from "../../../utils/show-tracklist.js";
import type { AdminApiReply } from "../types.js";

/** Admin list responses retain the creation timestamp selected from the database. */
export type AdminShowsJSON = ShowsJSON & {
	createdAt: Date;
	special?: { id: number; title: string };
	tracklist: ShowTracklistEntry[];
	description?: string;
	mixcloud_image_small: string;
	mixcloud_image_large: string;
};

const ShowFieldsPattern = {
	special_id: P.optional(P.union(P.when(isDatabaseId), P.nullish)),
	description: P.optional(P.string.maxLength(1000)),
	title: P.string,
	date: P.string,
	duration: P.number,
	url: P.string,
	djs: P.array(P.number),
	mixcloud_image_small: P.string,
	mixcloud_image_large: P.string,
	tags: P.optional(P.array(P.string)),
} as const;
export const CreateShowRequestPattern = {
	...ShowFieldsPattern,
	mixcloud_import_id: P.optional(
		P.number.int().between(1, Number.MAX_SAFE_INTEGER),
	),
} as const;
export type CreateShowRequest = P.infer<typeof CreateShowRequestPattern>;

/** Editing replaces the same fields as creation, retaining identity and createdAt. */
export const ModifyShowRequestPattern = {
	tracklist: P.optional(P.array(P.when(isShowTracklistEntry))),
	...ShowFieldsPattern,
	id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
} as const;
export type ModifyShowRequest = P.infer<typeof ModifyShowRequestPattern>;

export type ListShowsRoute = { Reply: AdminApiReply<AdminShowsJSON[]> };

export type CreateShowRoute = {
	Body: CreateShowRequest;
	Reply: AdminApiReply<AdminShowsJSON>;
};

export type ModifyShowRoute = {
	Body: ModifyShowRequest;
	Reply: AdminApiReply<AdminShowsJSON>;
};

export const RemoveShowRequestPattern = {
	id: P.number.int().between(1, Number.MAX_SAFE_INTEGER),
} as const;
export type RemoveShowRequest = P.infer<typeof RemoveShowRequestPattern>;
export type RemoveShowResponse = { id: number };
export type RemoveShowRoute = {
	Body: RemoveShowRequest;
	Reply: AdminApiReply<RemoveShowResponse>;
};

export type RefreshShowMixcloudResponse =
	| { status: "unlinked" | "unavailable" }
	| {
			status: "linked";
			importId: number;
			dataChanged: boolean;
			alias: string;
			tags: string[];
			description?: string;
			tracklist?: ShowTracklistEntry[];
	  };

export type RefreshShowMixcloudRoute = {
	Body: { id: number };
	Reply: AdminApiReply<RefreshShowMixcloudResponse>;
};

export const MixcloudObservedFieldsPattern = {
	title: P.string,
	tags: P.array(P.string),
	description: P.optional(P.string),
	tracklist: P.optional(P.array(P.when(isShowTracklistEntry))),
} as const;

export type MixcloudObservedFields = P.infer<
	typeof MixcloudObservedFieldsPattern
>;

export const ConfirmShowMixcloudEditPattern = {
	draft: ModifyShowRequestPattern,
	importId: P.when(isDatabaseId),
	observed: MixcloudObservedFieldsPattern,
	replaceUnavailable: P.optional(true),
	changes: {
		title: P.optional(P.string.regex(/\S/)),
		description: P.optional(true),
		tags: P.optional(true),
		tracklist: P.optional(true),
	},
} as const;

export type ConfirmShowMixcloudEditRequest = P.infer<
	typeof ConfirmShowMixcloudEditPattern
>;
export type ConfirmShowMixcloudEditResponse =
	| {
			status: "conflict";
			current: MixcloudObservedFields;
			fields: (keyof MixcloudObservedFields)[];
	  }
	| {
			status: "saved";
			mixcloud:
				| { status: "confirmed" }
				| {
						status: "failed" | "unconfirmed";
						url: string;
						retryToken?: string;
				  };
	  };

export type ConfirmShowMixcloudEditRoute = {
	Body: ConfirmShowMixcloudEditRequest;
	Reply: AdminApiReply<ConfirmShowMixcloudEditResponse> & {
		409: { error: string };
	};
};

export type RetryShowMixcloudEditResponse = {
	status: "confirmed" | "failed" | "unconfirmed" | "stale";
	fields?: {
		field: keyof MixcloudObservedFields;
		confirmed: boolean;
		expected: NonNullable<MixcloudObservedFields[keyof MixcloudObservedFields]>;
		actual?: NonNullable<MixcloudObservedFields[keyof MixcloudObservedFields]>;
	}[];
};
export type RetryShowMixcloudEditRoute = {
	Body: { token: string; checkOnly?: true };
	Reply: AdminApiReply<RetryShowMixcloudEditResponse>;
};

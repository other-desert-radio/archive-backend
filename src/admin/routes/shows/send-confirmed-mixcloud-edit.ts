import { isDeepStrictEqual } from "node:util";
import type { FastifyBaseLogger } from "fastify";
import { sql } from "kysely";
import type {
	MixcloudClient,
	MixcloudCloudcastDetails,
	MixcloudEdit,
} from "../../../mixcloud/index.js";
import {
	getMixcloudTracklist,
	persistConfirmedMixcloudFields,
} from "../mixcloud-imports/persist-mixcloud.js";
import type { TypedDatabase } from "../types.js";
import type { ConfirmedShowMixcloudEdit } from "./show-mixcloud-retry-token.js";
import type {
	MixcloudObservedFields,
	RetryShowMixcloudEditResponse,
} from "./types.js";

const tagNames = (tags: readonly string[]) =>
	[...new Set(tags.map((tag) => tag.trim().toLowerCase()))].sort();

const editFields = ["title", "description", "tags", "tracklist"] as const;
type EditField = (typeof editFields)[number];

const sameValue = (
	field: EditField,
	left: MixcloudEdit,
	right: MixcloudEdit,
) =>
	field === "tags" && left.tags !== undefined && right.tags !== undefined
		? isDeepStrictEqual(tagNames(left.tags), tagNames(right.tags))
		: isDeepStrictEqual(left[field], right[field]);

const readMixcloudFields = (
	cloudcast: MixcloudCloudcastDetails,
): MixcloudObservedFields => {
	const tracklist = getMixcloudTracklist(cloudcast);
	return {
		title: cloudcast.name,
		tags: cloudcast.tags.map(({ name }) => name),
		...(cloudcast.description === undefined
			? {}
			: { description: cloudcast.description }),
		...(tracklist === undefined ? {} : { tracklist }),
	};
};

export const changedRemoteFields = (
	edit: MixcloudEdit,
	observed: MixcloudObservedFields,
	cloudcast: MixcloudCloudcastDetails,
) => {
	const current = readMixcloudFields(cloudcast);
	const fields = editFields.filter(
		(field) =>
			edit[field] !== undefined && !sameValue(field, observed, current),
	);
	return { current, fields };
};

// PostgreSQL changes xmin even when a later save writes identical Show values.
export const showRowRevision = sql<string>`shows.xmin::text`.as("revision");

export const sendConfirmedMixcloudEdit = async (
	database: TypedDatabase,
	confirmed: ConfirmedShowMixcloudEdit,
	client: MixcloudClient | undefined,
	token: string | undefined,
	logger: FastifyBaseLogger,
): Promise<RetryShowMixcloudEditResponse["status"]> =>
	database.transaction().execute(async (transaction) => {
		const { showId, importId, key, revision, observed, edit } = confirmed;
		const links = await transaction
			.selectFrom("mixcloud_import")
			.select([
				"id",
				"key",
				"name",
				"mixcloud_tags",
				"remote_description",
				"remote_tracklist",
				"created_time",
			])
			.where("show_id", "=", showId)
			.orderBy("id")
			.limit(2)
			.forUpdate()
			.execute();
		if (
			links.length !== 1 ||
			links[0]?.id !== importId ||
			links[0].key !== key
		) {
			return "stale";
		}
		const locked = await transaction
			.selectFrom("shows")
			.select(showRowRevision)
			.where("id", "=", showId)
			.forUpdate()
			.executeTakeFirst();
		if (locked?.revision !== revision) {
			return "stale";
		}
		if (!client) {
			return "failed";
		}
		const baseline = links[0];
		const stored: MixcloudEdit = {
			title: baseline.name ?? undefined,
			tags: baseline.mixcloud_tags?.map(({ name }) => name),
			description: baseline.remote_description ?? undefined,
			tracklist: baseline.remote_tracklist ?? undefined,
		};
		const reconcile = (
			cloudcast: MixcloudCloudcastDetails,
			confirmed: EditField[],
		) =>
			persistConfirmedMixcloudFields(
				transaction,
				cloudcast,
				baseline,
				confirmed.filter((field) => sameValue(field, stored, observed)),
			);

		const before = await client.getCloudcast(key);
		const current = readMixcloudFields(before);
		const requested = editFields.filter((field) => edit[field] !== undefined);
		const visible = requested.filter((field) =>
			sameValue(field, edit, current),
		);
		await reconcile(before, visible);
		const remaining = requested.filter((field) => !visible.includes(field));
		if (remaining.length === 0) {
			return "confirmed";
		}
		const unobserved = remaining.filter(
			(field) => current[field] === undefined && observed[field] !== undefined,
		);
		if (
			remaining.some(
				(field) =>
					!unobserved.includes(field) && !sameValue(field, observed, current),
			)
		) {
			return "stale";
		}
		if (unobserved.length > 0) {
			return "unconfirmed";
		}
		if (!token) {
			return "failed";
		}

		const pending = { ...edit };
		for (const field of visible) {
			delete pending[field];
		}
		const outcome = await client.editCloudcast(token, key, pending);
		logger.info(
			{
				showId,
				providerStatus: outcome.providerStatus,
				reason: outcome.success ? undefined : outcome.reason,
				response: outcome.response,
			},
			"[Show Mixcloud Edit] provider response",
		);
		// An unexpected response or timeout can occur after Mixcloud applied the edit.
		if (
			!outcome.success &&
			outcome.reason !== "unexpected_response" &&
			outcome.reason !== "timeout"
		) {
			return "failed";
		}
		const readback = await client.getCloudcast(key).catch(() => undefined);
		if (!readback) {
			return "unconfirmed";
		}
		const updated = readMixcloudFields(readback);
		const verified = remaining.filter((field) =>
			sameValue(field, edit, updated),
		);
		await reconcile(readback, verified);
		return verified.length === remaining.length ? "confirmed" : "unconfirmed";
	});

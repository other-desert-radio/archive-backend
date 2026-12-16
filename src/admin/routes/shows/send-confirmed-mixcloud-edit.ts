import { isDeepStrictEqual } from "node:util";
import { sql } from "kysely";
import type {
	MixcloudClient,
	MixcloudCloudcastDetails,
	MixcloudEdit,
} from "../../../mixcloud/index.js";
import { getMixcloudTracklist } from "../mixcloud-imports/persist-mixcloud.js";
import type { TypedDatabase } from "../types.js";
import type { ConfirmedShowMixcloudEdit } from "./show-mixcloud-retry-token.js";
import type {
	MixcloudObservedFields,
	RetryShowMixcloudEditResponse,
} from "./types.js";

const tagNames = (tags: readonly string[]) =>
	[...new Set(tags.map((tag) => tag.trim().toLowerCase()))].sort();

export const changedRemoteFields = (
	edit: MixcloudEdit,
	observed: MixcloudObservedFields,
	cloudcast: MixcloudCloudcastDetails,
) => {
	const tracklist = getMixcloudTracklist(cloudcast);
	const current: MixcloudObservedFields = {
		title: cloudcast.name,
		tags: cloudcast.tags.map(({ name }) => name),
		...(cloudcast.description === undefined
			? {}
			: { description: cloudcast.description }),
		...(tracklist === undefined ? {} : { tracklist }),
	};
	const fields = (
		["title", "description", "tags", "tracklist"] as const
	).filter(
		(field) =>
			edit[field] !== undefined &&
			(field === "tags"
				? !isDeepStrictEqual(tagNames(observed.tags), tagNames(current.tags))
				: !isDeepStrictEqual(observed[field], current[field])),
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
): Promise<RetryShowMixcloudEditResponse["status"]> =>
	database.transaction().execute(async (transaction) => {
		const { showId, importId, key, revision, observed, edit } = confirmed;
		const links = await transaction
			.selectFrom("mixcloud_import")
			.select(["id", "key"])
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
		if (!client || !token) {
			return "failed";
		}
		const cloudcast = await client.getCloudcast(key);
		if (changedRemoteFields(edit, observed, cloudcast).fields.length > 0) {
			return "stale";
		}
		const outcome = await client.editCloudcast(token, key, edit);
		return outcome.success ? "accepted" : "failed";
	});

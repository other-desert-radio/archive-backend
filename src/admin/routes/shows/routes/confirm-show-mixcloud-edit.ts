import { isDeepStrictEqual } from "node:util";
import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../auth/access.js";
import type {
	MixcloudCloudcastDetails,
	MixcloudEdit,
} from "../../../../mixcloud/index.js";
import type { MixcloudRouteDependencies } from "../../mixcloud/types.js";
import { getMixcloudTracklist } from "../../mixcloud-imports/persist-mixcloud.js";
import type { TypedDatabase } from "../../types.js";
import { normalizeModifyShowRequest } from "../normalize-create-show-request.js";
import { loadSavedShow, saveShowInTransaction } from "../save-show.js";
import {
	ConfirmShowMixcloudEditPattern,
	type ConfirmShowMixcloudEditRoute,
	type MixcloudObservedFields,
} from "../types.js";

const tagNames = (tags: readonly string[]) =>
	[...new Set(tags.map((tag) => tag.trim().toLowerCase()))].sort();

const changedRemoteFields = (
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

export const confirmShowMixcloudEditHandler =
	(
		database: TypedDatabase,
		auth: MixcloudRouteDependencies["auth"],
		integration: MixcloudRouteDependencies["integration"],
	) =>
	async (
		request: FastifyRequest<ConfirmShowMixcloudEditRoute>,
		reply: FastifyReply<ConfirmShowMixcloudEditRoute>,
	) => {
		reply.header("Cache-Control", "no-store");
		if (!isMatching(ConfirmShowMixcloudEditPattern, request.body)) {
			return reply.code(400).send({ error: "Validation error" });
		}
		const { draft, importId, changes, observed, replaceUnavailable } =
			request.body;
		const showId = draft.id;
		request.log.info({ showId }, "[Show Mixcloud Edit] confirmation started");
		try {
			const normalized = normalizeModifyShowRequest(draft);
			const edit: MixcloudEdit = {
				...(changes.title === undefined ? {} : { title: changes.title.trim() }),
				...(changes.description && normalized.description !== undefined
					? { description: normalized.description }
					: {}),
				...(changes.tags ? { tags: normalized.tags } : {}),
				...(changes.tracklist && normalized.tracklist !== undefined
					? { tracklist: normalized.tracklist }
					: {}),
			};
			if (
				Object.keys(edit).length === 0 ||
				(changes.description && !edit.description) ||
				(edit.tags !== undefined &&
					(edit.tags.length === 0 || edit.tags.length > 5)) ||
				(changes.tracklist && !edit.tracklist?.length)
			) {
				return reply
					.code(400)
					.send({ error: "Choose at least one supported Mixcloud change." });
			}

			if (
				!replaceUnavailable &&
				((changes.description && observed.description === undefined) ||
					(changes.tracklist && observed.tracklist === undefined))
			) {
				return reply.code(400).send({
					error: "Confirm replacement of unavailable Mixcloud values.",
				});
			}

			const { user } = await getAccountSession(auth, request);
			const token = await integration?.store
				.getAccessToken(user.id)
				.catch(() => undefined);
			const saved = await database
				.transaction()
				.execute(async (transaction) => {
					const links = await transaction
						.selectFrom("mixcloud_import")
						.select(["id", "key"])
						.where("show_id", "=", showId)
						.orderBy("id")
						.limit(2)
						.forUpdate()
						.execute();
					const [link] = links;
					if (links.length !== 1 || link?.id !== importId) {
						return { status: "link_changed" } as const;
					}
					if (integration && token) {
						const cloudcast = await integration.client
							.getCloudcast(link.key)
							.catch(() => undefined);
						if (!cloudcast) {
							return { status: "unavailable" } as const;
						}
						const conflict = changedRemoteFields(edit, observed, cloudcast);
						if (conflict.fields.length > 0) {
							return { status: "conflict", ...conflict } as const;
						}
					}
					const show = await saveShowInTransaction(
						transaction,
						normalized,
						showId,
					);
					return show === undefined
						? ({ status: "missing" } as const)
						: ({ status: "saved", show, key: link.key } as const);
				});
			if (saved.status === "link_changed") {
				return reply.code(409).send({
					error: "The Mixcloud link changed. Reopen Edit Show before sending.",
				});
			}
			if (saved.status === "unavailable") {
				return reply.code(409).send({
					error:
						"Mixcloud could not be checked. Try again or save archive only.",
				});
			}
			if (saved.status === "conflict") {
				return reply.code(200).send(saved);
			}
			if (saved.status === "missing") {
				return reply.code(404).send({ error: "Not Found" });
			}
			request.log.info({ showId }, "[Show Mixcloud Edit] archive saved");
			const url = new URL("https://www.mixcloud.com");
			url.pathname = saved.key;
			const accepted =
				integration &&
				token &&
				(await database
					.transaction()
					.execute(async (transaction) => {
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
							links[0].key !== saved.key
						) {
							return false;
						}
						const locked = await transaction
							.selectFrom("shows")
							.select("id")
							.where("id", "=", showId)
							.forUpdate()
							.executeTakeFirst();
						if (
							!locked ||
							!isDeepStrictEqual(
								await loadSavedShow(transaction, showId),
								saved.show,
							)
						) {
							return false;
						}
						const cloudcast = await integration.client.getCloudcast(saved.key);
						if (
							changedRemoteFields(edit, observed, cloudcast).fields.length > 0
						) {
							return false;
						}
						const outcome = await integration.client.editCloudcast(
							token,
							saved.key,
							edit,
						);
						return outcome.success;
					})
					.catch(() => false));

			request.log.info(
				{ showId, accepted: Boolean(accepted) },
				"[Show Mixcloud Edit] finished",
			);
			return reply.code(200).send({
				status: "saved",
				mixcloud: accepted
					? { status: "accepted" }
					: { status: "failed", url: url.href },
			});
		} catch (error) {
			if (error instanceof AccountError) {
				return reply.code(409).send({
					error: "Your session changed. Sign in again before sending.",
				});
			}
			if (
				error instanceof Error &&
				[
					"Validation error",
					"One or more selected DJs do not exist",
					"Selected Special does not exist",
					"A Show requires DJs or a Special",
				].includes(error.message)
			) {
				return reply.code(400).send({ error: error.message });
			}
			request.log.error({ showId }, "[Show Mixcloud Edit] archive save failed");
			return reply.code(500).send({ error: "Unable to save show" });
		}
	};

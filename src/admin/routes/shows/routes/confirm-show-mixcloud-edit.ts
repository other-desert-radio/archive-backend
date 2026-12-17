import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../auth/access.js";
import type { MixcloudRouteDependencies } from "../../mixcloud/types.js";
import type { TypedDatabase } from "../../types.js";
import { normalizeModifyShowRequest } from "../normalize-create-show-request.js";
import { saveShowInTransaction } from "../save-show.js";
import {
	changedRemoteFields,
	sendConfirmedMixcloudEdit,
	showRowRevision,
} from "../send-confirmed-mixcloud-edit.js";
import { signShowMixcloudRetry } from "../show-mixcloud-retry-token.js";
import {
	ConfirmShowMixcloudEditPattern,
	type ConfirmShowMixcloudEditRoute,
} from "../types.js";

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
			const edit = {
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
				(changes.description && edit.description === undefined) ||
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

			const secret = auth.options?.secret;
			if (!secret) {
				return reply
					.code(500)
					.send({ error: "Mixcloud confirmation is unavailable." });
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
					if (!show) {
						return { status: "missing" } as const;
					}
					const { revision } = await transaction
						.selectFrom("shows")
						.select(showRowRevision)
						.where("id", "=", showId)
						.executeTakeFirstOrThrow();
					return { status: "saved", key: link.key, revision } as const;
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
			const confirmed = {
				showId,
				importId,
				key: saved.key,
				revision: saved.revision,
				observed,
				edit,
			};
			const status = await sendConfirmedMixcloudEdit(
				database,
				confirmed,
				integration?.client,
				token,
				request.log,
			).catch(() => "failed" as const);

			request.log.info({ showId, status }, "[Show Mixcloud Edit] finished");
			return reply.code(200).send({
				status: "saved",
				mixcloud:
					status === "confirmed"
						? { status: "confirmed" }
						: {
								status: status === "unconfirmed" ? "unconfirmed" : "failed",
								url: url.href,
								...(status !== "stale"
									? {
											retryToken: signShowMixcloudRetry(
												confirmed,
												user.id,
												secret,
											),
										}
									: {}),
							},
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

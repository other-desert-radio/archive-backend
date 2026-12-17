import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching, P } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../auth/access.js";
import type { MixcloudRouteDependencies } from "../../mixcloud/types.js";
import type { TypedDatabase } from "../../types.js";
import { sendConfirmedMixcloudEdit } from "../send-confirmed-mixcloud-edit.js";
import { readShowMixcloudRetry } from "../show-mixcloud-retry-token.js";
import type { RetryShowMixcloudEditRoute } from "../types.js";

export const retryShowMixcloudEditHandler =
	(
		database: TypedDatabase,
		auth: MixcloudRouteDependencies["auth"],
		integration: MixcloudRouteDependencies["integration"],
	) =>
	async (
		request: FastifyRequest<RetryShowMixcloudEditRoute>,
		reply: FastifyReply<RetryShowMixcloudEditRoute>,
	) => {
		reply.header("Cache-Control", "no-store");
		const secret = auth.options?.secret;
		if (
			!secret ||
			!isMatching(
				{ token: P.string.minLength(1), checkOnly: P.optional(true) },
				request.body,
			)
		) {
			return reply.code(400).send({ error: "Invalid Mixcloud retry." });
		}
		const saved = readShowMixcloudRetry(request.body.token, secret);
		try {
			const { user } = await getAccountSession(auth, request);
			if (!saved || saved.userId !== user.id) {
				return reply.code(400).send({ error: "Invalid Mixcloud retry." });
			}
			if (saved.expiresAt <= Date.now()) {
				return reply.code(200).send({ status: "stale" });
			}
			request.log.info(
				{ showId: saved.showId },
				"[Show Mixcloud Edit] follow-up started",
			);
			const checkOnly = request.body.checkOnly === true;
			const action = checkOnly ? "check" : "retry";
			const token = checkOnly
				? undefined
				: await integration?.store
						.getAccessToken(user.id)
						.catch(() => undefined);
			const result = await sendConfirmedMixcloudEdit(
				database,
				saved,
				integration?.client,
				token,
				request.log,
				checkOnly,
			).catch(() => ({
				status: checkOnly ? ("unconfirmed" as const) : ("failed" as const),
			}));
			request.log.info(
				{ showId: saved.showId, status: result.status, action },
				"[Show Mixcloud Edit] follow-up finished",
			);
			return reply.code(200).send(result);
		} catch (error) {
			if (error instanceof AccountError) {
				return reply.code(400).send({
					error: "Your session changed. Sign in again before retrying.",
				});
			}
			request.log.error("[Show Mixcloud Edit] retry failed");
			return reply.code(500).send({ error: "Unable to retry Mixcloud edit." });
		}
	};

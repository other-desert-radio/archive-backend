import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../auth/access.js";
import { isDatabaseId } from "../../../../utils/index.js";
import type { MixcloudRouteDependencies } from "../../mixcloud/types.js";
import type { TypedDatabase } from "../../types.js";
import { coordinateTagDeletion } from "../coordinate-tag-deletion.js";
import {
	readTagDeletionRetry,
	signTagDeletionRetry,
} from "../tag-deletion-retry-token.js";
import { RemoveTagRequestPattern, type RemoveTagRoute } from "../types.js";

export const removeTagHandler =
	(
		database: TypedDatabase,
		integration?: MixcloudRouteDependencies["integration"],
		auth?: MixcloudRouteDependencies["auth"],
	) =>
	async (
		request: FastifyRequest<RemoveTagRoute>,
		reply: FastifyReply<RemoveTagRoute>,
	) => {
		reply.header("Cache-Control", "no-store");
		if (!isMatching(RemoveTagRequestPattern)(request.body)) {
			request.log.warn("[Tag Deletion] rejected -- invalid request shape");
			return reply.code(400).send({ error: "Validation error" });
		}
		const { id, action, retryToken } = request.body;
		if (!isDatabaseId(id)) {
			return reply.code(404).send({ error: "Not Found" });
		}
		try {
			// Delete anyway must not depend on connection state or credential storage.
			if (action === "delete_anyway") {
				const result = await coordinateTagDeletion({
					database,
					logger: request.log,
					tagId: id,
					action,
				});
				return result.status === "deleted"
					? reply.code(200).send({ id: result.id })
					: reply.code(404).send({ error: "Not Found" });
			}
			const session = auth ? await getAccountSession(auth, request) : undefined;
			const secret = auth?.options?.secret;
			const saved =
				retryToken && secret
					? readTagDeletionRetry({ token: retryToken, secret })
					: undefined;
			if (
				retryToken &&
				(!saved ||
					saved.userId !== session?.user.id ||
					saved.tag.id !== id ||
					saved.expiresAt <= Date.now())
			) {
				request.log.warn(
					{ tagId: id },
					`[Tag Deletion] rejected -- invalid or expired retry, tag: ${id}`,
				);
				return reply.code(400).send({
					error:
						"Invalid or expired tag deletion retry. Reload the impact and try again.",
				});
			}
			if (saved) {
				const current = await database
					.selectFrom("tags")
					.select(["title", "mixcloud_key"])
					.where("id", "=", id)
					.executeTakeFirst();
				if (!current) {
					return reply.code(404).send({ error: "Not Found" });
				}
				if (
					current.title !== saved.tag.title ||
					(current.mixcloud_key ?? undefined) !== saved.tag.mixcloud_key
				) {
					return reply.code(400).send({
						error: "The tag changed. Reload the impact before retrying.",
					});
				}
			}
			let token: string | undefined;
			if (integration && session) {
				try {
					token = await integration.store.getAccessToken(session.user.id);
				} catch {
					request.log.warn(
						{ tagId: id },
						`[Tag Deletion] credentials unavailable -- tag: ${id}`,
					);
				}
			}
			const result = await coordinateTagDeletion({
				database,
				client: integration?.client,
				token,
				logger: request.log,
				tagId: id,
				action: "sync",
				confirmed: saved?.confirmed,
				confirmedForTag: saved?.tag,
			});
			if (isMatching({ status: "deleted" }, result)) {
				return reply.code(200).send({ id: result.id });
			}
			if (isMatching({ status: "not_found" }, result)) {
				return reply.code(404).send({ error: "Not Found" });
			}
			if (!secret || !session) {
				request.log.error(
					{ tagId: id },
					`[Tag Deletion] retry signing unavailable -- tag: ${id}`,
				);
				return reply
					.code(500)
					.send({ error: "Unable to prepare tag deletion retry." });
			}
			return reply.code(409).send({
				error:
					"Some Mixcloud updates need attention. The archive tag has not been deleted.",
				failures: result.failures,
				retryToken: signTagDeletionRetry({
					state: {
						userId: session.user.id,
						tag: result.tag,
						confirmed: result.confirmed,
					},
					secret,
				}),
			});
		} catch (error) {
			if (error instanceof AccountError) {
				return reply.code(400).send({
					error: "Your session changed. Sign in again before deleting the tag.",
				});
			}
			// Provider failures are reported per Show by the coordinator; avoid raw credentials/errors here.
			request.log.error(
				{
					tagId: id,
					errorName: error instanceof Error ? error.name : "Unknown",
				},
				`[Tag Deletion] failed -- tag: ${id}`,
			);
			return reply.code(500).send({ error: "Internal Server Error" });
		}
	};

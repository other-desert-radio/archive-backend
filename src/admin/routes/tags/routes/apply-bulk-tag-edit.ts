import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching, P } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../auth/access.js";
import type { ArchiveAuth } from "../../../../auth/auth.js";
import { BulkTagEditError, type BulkTagEditService } from "../bulk-tag-edit.js";
import type { ApplyBulkTagEditRoute } from "../types.js";

export const applyBulkTagEditHandler =
	(auth: ArchiveAuth, service: BulkTagEditService) =>
	async (
		request: FastifyRequest<ApplyBulkTagEditRoute>,
		reply: FastifyReply<ApplyBulkTagEditRoute>,
	) => {
		reply.header("Cache-Control", "private, no-store");
		const body = request.body;
		if (
			!isMatching(
				{
					preview_id: P.string.regex(
						/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
					),
				},
				body,
			) ||
			Object.keys(body).some((key) => key !== "preview_id")
		)
			return reply.code(400).send({ error: "Supply only a valid preview_id." });
		request.log.info("[Bulk Tag Apply] started");
		try {
			const { user } = await getAccountSession(auth, request);
			const result = await service.apply(user.id, body.preview_id);
			request.log.info({ counts: result.counts }, "[Bulk Tag Apply] completed");
			return reply.code(200).send(result);
		} catch (error) {
			if (error instanceof BulkTagEditError)
				return reply.code(error.status).send({ error: error.message });
			if (error instanceof AccountError)
				return reply
					.code(error.status === 401 ? 401 : 403)
					.send({ error: error.message });
			request.log.error({ err: error }, "[Bulk Tag Apply] failed");
			return reply
				.code(500)
				.send({ error: "Could not save tag changes. Try again." });
		}
	};

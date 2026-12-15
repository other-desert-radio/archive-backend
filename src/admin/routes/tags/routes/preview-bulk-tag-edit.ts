import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../auth/access.js";
import type { ArchiveAuth } from "../../../../auth/auth.js";
import { BulkTagEditError, type BulkTagEditService } from "../bulk-tag-edit.js";
import {
	BulkTagEditRequestPattern,
	type PreviewBulkTagEditRoute,
} from "../types.js";

/** POST /tags/bulk-edit/preview; derive ownership from the archive session. */
export const previewBulkTagEditHandler =
	(auth: ArchiveAuth, service: BulkTagEditService) =>
	async (
		request: FastifyRequest<PreviewBulkTagEditRoute>,
		reply: FastifyReply<PreviewBulkTagEditRoute>,
	) => {
		reply.header("Cache-Control", "private, no-store");
		request.log.info("[Bulk Tag Preview] preparation started");
		const body = request.body;
		if (
			Array.isArray(body) ||
			!isMatching(BulkTagEditRequestPattern, body) ||
			Object.keys(body).some(
				(key) =>
					key !== "exclude_reviewed" &&
					key !== "text_transform" &&
					key !== "color_rules",
			)
		) {
			request.log.warn(
				"[Bulk Tag Preview] preparation rejected -- invalid request",
			);
			return reply.code(400).send({
				error:
					"Invalid bulk tag edit request. Supply exclude_reviewed, text_transform, and optional color_rules.",
			});
		}
		try {
			const { user } = await getAccountSession(auth, request);
			const preview = await service.prepare(user.id, body);
			request.log.info(
				{ previewId: preview.preview_id, counts: preview.counts },
				"[Bulk Tag Preview] preparation completed",
			);
			return reply.code(200).send(preview);
		} catch (error) {
			if (error instanceof BulkTagEditError) {
				request.log.warn(
					{ statusCode: error.status },
					"[Bulk Tag Preview] preparation rejected",
				);
				return reply.code(error.status).send({ error: error.message });
			}
			if (error instanceof AccountError)
				return reply
					.code(error.status === 401 ? 401 : 403)
					.send({ error: error.message });
			request.log.error(
				{ err: error },
				"[Bulk Tag Preview] preparation failed",
			);
			return reply
				.code(500)
				.send({ error: "Could not preview tag changes. Try again." });
		}
	};

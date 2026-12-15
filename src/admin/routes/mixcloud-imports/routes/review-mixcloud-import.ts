import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching } from "ts-pattern";
import type { TypedDatabase } from "../../types.js";
import { reviewMixcloudImport } from "../review-mixcloud-import.js";
import {
	ReviewMixcloudImportPattern,
	type ReviewMixcloudImportRoute,
} from "../types.js";

export const reviewMixcloudImportHandler =
	(database: TypedDatabase) =>
	async (
		request: FastifyRequest<ReviewMixcloudImportRoute>,
		reply: FastifyReply<ReviewMixcloudImportRoute>,
	) => {
		const body: unknown = request.body;
		if (!isMatching(ReviewMixcloudImportPattern, body)) {
			request.log.warn("[Mixcloud Review] rejected -- invalid request");
			return reply.code(400).send({ error: "Validation error" });
		}
		request.log.info(
			{ id: body.id, action: body.action },
			"[Mixcloud Review] saving",
		);
		try {
			const result = await reviewMixcloudImport(database, body);
			if (!result)
				return reply
					.code(404)
					.send({ error: "Linked Mixcloud import not found" });
			request.log.info(
				{ id: result.id, showId: result.show.id, action: body.action },
				"[Mixcloud Review] saved",
			);
			return result;
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Internal Server Error";
			if (message.startsWith("Mixcloud source changed")) {
				request.log.warn(
					{ id: body.id },
					"[Mixcloud Review] rejected -- stale source",
				);
				return reply.code(409).send({ error: message });
			}
			if (
				[
					"Validation error",
					"One or more selected DJs do not exist",
					"Selected Special does not exist",
					"A Show requires DJs or a Special",
				].includes(message)
			) {
				request.log.warn(
					{ id: body.id, reason: message },
					"[Mixcloud Review] rejected",
				);
				return reply.code(400).send({ error: message });
			}
			request.log.error(
				{ err: error, id: body.id },
				"[Mixcloud Review] failed",
			);
			return reply.code(500).send({ error: "Internal Server Error" });
		}
	};

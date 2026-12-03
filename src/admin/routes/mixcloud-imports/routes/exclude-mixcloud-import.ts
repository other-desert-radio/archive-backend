import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching, P } from "ts-pattern";
import type { TypedDatabase } from "../../types.js";
import type { ExcludeMixcloudImportRoute } from "../types.js";

export const excludeMixcloudImportHandler =
	(database: TypedDatabase) =>
	async (
		request: FastifyRequest<ExcludeMixcloudImportRoute>,
		reply: FastifyReply<ExcludeMixcloudImportRoute>,
	) => {
		const body: unknown = request.body;
		if (
			!isMatching(
				{ id: P.number.int().positive(), excluded_from_import: P.boolean },
				body,
			)
		)
			return reply.code(400).send({
				error: "A positive ID and boolean exclusion flag are required",
			});
		request.log.info({ id: body.id }, "[Mixcloud Exclusion] saving");
		try {
			const row = await database
				.updateTable("mixcloud_import")
				.set({ excluded_from_import: body.excluded_from_import })
				.where("id", "=", body.id)
				.where("show_id", "is", null)
				.returning(["id", "excluded_from_import"])
				.executeTakeFirst();
			if (!row)
				return reply
					.code(404)
					.send({ error: "Pending Mixcloud import not found" });
			request.log.info({ id: row.id }, "[Mixcloud Exclusion] saved");
			return row;
		} catch (error) {
			request.log.error(
				{ err: error, id: body.id },
				"[Mixcloud Exclusion] failed",
			);
			return reply.code(500).send({ error: "Internal Server Error" });
		}
	};

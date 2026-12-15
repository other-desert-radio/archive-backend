import type { FastifyReply, FastifyRequest } from "fastify";
import type { TypedDatabase } from "../../types.js";
import { loadTagColorSettings } from "../tag-color-settings.js";
import type { GetTagColorSettingsRoute } from "../types.js";

/** GET /tags/color-settings beneath the shared archive session guard. */
export const getTagColorSettingsHandler =
	(database: TypedDatabase) =>
	async (
		request: FastifyRequest<GetTagColorSettingsRoute>,
		reply: FastifyReply<GetTagColorSettingsRoute>,
	) => {
		reply.header("Cache-Control", "private, no-store");
		request.log.info("[Tag Color Settings] load started");
		try {
			const settings = await loadTagColorSettings(database);
			request.log.info("[Tag Color Settings] load completed");
			return reply
				.code(200)
				.send({ ...settings, updated_at: settings.updated_at.toISOString() });
		} catch (error) {
			request.log.error({ err: error }, "[Tag Color Settings] load failed");
			return reply
				.code(500)
				.send({ error: "Could not load tag color settings." });
		}
	};

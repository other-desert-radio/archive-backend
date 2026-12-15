import type { FastifyReply, FastifyRequest } from "fastify";
import type { TypedDatabase } from "../../types.js";
import type { GetTagColorSettingsRoute } from "../types.js";

/** GET /tags/color-settings beneath the shared archive session guard. */
export const getTagColorSettingsHandler =
	(_database: TypedDatabase) =>
	async (
		_request: FastifyRequest<GetTagColorSettingsRoute>,
		_reply: FastifyReply<GetTagColorSettingsRoute>,
	): Promise<void> => {
		throw new Error("Not implemented: getTagColorSettingsHandler");
	};

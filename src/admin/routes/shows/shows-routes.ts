import type { FastifyPluginAsync } from "fastify";
import type { MixcloudClient } from "../../../mixcloud/index.js";
import type { TypedDatabase } from "../types.js";
import { createShowHandler } from "./routes/create-show.js";
import { listShowsHandler } from "./routes/list-shows.js";
import { modifyShowHandler } from "./routes/modify-show.js";
import { refreshShowMixcloudHandler } from "./routes/refresh-show-mixcloud.js";
import { removeShowHandler } from "./routes/remove-show.js";
import type {
	CreateShowRoute,
	ListShowsRoute,
	ModifyShowRoute,
	RefreshShowMixcloudRoute,
	RemoveShowRoute,
} from "./types.js";

/** Registers authenticated Shows API routes. */
export const showRoutes =
	(database: TypedDatabase, mixcloud?: MixcloudClient): FastifyPluginAsync =>
	async (app) => {
		app.get<ListShowsRoute>("/shows", listShowsHandler(database));

		app.post<CreateShowRoute>("/create-show", createShowHandler(database));

		app.post<RemoveShowRoute>("/remove-show", removeShowHandler(database));

		app.post<RefreshShowMixcloudRoute>(
			"/shows/refresh-mixcloud",
			refreshShowMixcloudHandler(database, mixcloud),
		);

		app.post<ModifyShowRoute>("/modify-show", modifyShowHandler(database));
	};

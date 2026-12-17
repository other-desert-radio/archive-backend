import type { FastifyPluginAsync } from "fastify";
import type { MixcloudRouteDependencies } from "../mixcloud/types.js";
import type { TypedDatabase } from "../types.js";
import { confirmShowMixcloudEditHandler } from "./routes/confirm-show-mixcloud-edit.js";
import { createShowHandler } from "./routes/create-show.js";
import { listShowsHandler } from "./routes/list-shows.js";
import { modifyShowHandler } from "./routes/modify-show.js";
import { refreshShowMixcloudHandler } from "./routes/refresh-show-mixcloud.js";
import { removeShowHandler } from "./routes/remove-show.js";
import { retryShowMixcloudEditHandler } from "./routes/retry-show-mixcloud-edit.js";
import type {
	ConfirmShowMixcloudEditRoute,
	CreateShowRoute,
	ListShowsRoute,
	ModifyShowRoute,
	RefreshShowMixcloudRoute,
	RemoveShowRoute,
	RetryShowMixcloudEditRoute,
} from "./types.js";

/** Registers authenticated Shows API routes. */
export const showRoutes =
	(
		database: TypedDatabase,
		mixcloud?: MixcloudRouteDependencies["integration"],
		auth?: MixcloudRouteDependencies["auth"],
	): FastifyPluginAsync =>
	async (app) => {
		app.get<ListShowsRoute>("/shows", listShowsHandler(database));

		app.post<CreateShowRoute>("/create-show", createShowHandler(database));

		app.post<RemoveShowRoute>("/remove-show", removeShowHandler(database));

		app.post<RefreshShowMixcloudRoute>(
			"/shows/refresh-mixcloud",
			refreshShowMixcloudHandler(database, mixcloud?.client),
		);

		if (auth) {
			app.post<ConfirmShowMixcloudEditRoute>(
				"/shows/confirm-mixcloud-edit",
				confirmShowMixcloudEditHandler(database, auth, mixcloud),
			);
			app.post<RetryShowMixcloudEditRoute>(
				"/shows/retry-mixcloud-edit",
				retryShowMixcloudEditHandler(database, auth, mixcloud),
			);
		}

		app.post<ModifyShowRoute>("/modify-show", modifyShowHandler(database));
	};

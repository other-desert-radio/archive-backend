import Fastify from "fastify";
import { adminRoutes } from "./admin/admin.js";
import type { MixcloudIntegration } from "./admin/routes/mixcloud/index.js";
import type { PublicationRouteDependencies } from "./admin/routes/publication/index.js";
import type { auth } from "./auth/auth.js";
import { db } from "./db/db.js";
import { accountRoutes } from "./routes/account/index.js";
import { authRoutes } from "./routes/auth/index.js";
import { healthRoutes } from "./routes/health/index.js";
import { requestPathForLog } from "./utils/index.js";
import { PrettyLogStream } from "./utils/pretty-log-stream.js";

type BetterAuth = typeof auth;

export const buildApp = (
	auth: BetterAuth,
	publication?: Omit<PublicationRouteDependencies, "auth" | "database">,
	mixcloud?: MixcloudIntegration,
) => {
	const app = Fastify({
		disableRequestLogging: true,
		logger: {
			level: "info",
			timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
			stream: new PrettyLogStream(),
		},
	});
	app.addHook("onRequest", async (request) => {
		request.log.debug(
			`[HTTP] incoming request -- method: ${request.method}, url: ${requestPathForLog(request.url)}`,
		);
	});
	app.addHook("onResponse", async (request, reply) => {
		request.log.debug(
			`[HTTP] request completed -- method: ${request.method}, url: ${requestPathForLog(request.url)}, status: ${reply.statusCode}`,
		);
	});

	app.register(healthRoutes);
	app.register(adminRoutes(auth, db, publication, mixcloud));
	app.register(authRoutes(auth));
	app.register(accountRoutes(auth, db));

	return app;
};

import { fileURLToPath } from "node:url";
import { sql } from "kysely";
import { buildApp } from "./app.js";
import { auth } from "./auth/auth.js";
import { db, pool } from "./db/db.js";
import {
	createMixcloudClient,
	createMixcloudStore,
	readMixcloudConfig,
} from "./mixcloud/index.js";
import {
	createAutoPublishArchive,
	createPublicationNotifications,
	createPublicationRunner,
	type PublicationNotifications,
	type PublicationRunner,
	readPublicationConfig,
	readPublicationStatus,
} from "./publication/index.js";

import { startScheduler } from "./scheduler/index.js";

const port = Number(process.env.PORT ?? 43827);
let app: ReturnType<typeof buildApp> | undefined;
let runner: PublicationRunner | undefined;
let scheduler: ReturnType<typeof startScheduler> | undefined;
let notifications: PublicationNotifications | undefined;

const close = async () => {
	try {
		await scheduler?.close();
		await notifications?.close();
	} finally {
		try {
			await runner?.close();
		} finally {
			await db.destroy();
		}
	}
};

const start = async () => {
	const mixcloudConfig = readMixcloudConfig(process.env);
	const mixcloud = mixcloudConfig
		? {
				client: createMixcloudClient(mixcloudConfig),
				store: createMixcloudStore(db, mixcloudConfig.tokenEncryptionKey),
			}
		: undefined;
	// health check on the database
	await sql`select 1`.execute(db);
	const config = readPublicationConfig(
		process.env,
		fileURLToPath(new URL("../", import.meta.url)),
	);
	runner = await createPublicationRunner(db, config);
	notifications = await createPublicationNotifications(pool);
	app = buildApp(auth, { config, runner, notifications }, mixcloud);
	app.addHook("onClose", close);
	const address = await app.listen({ host: "0.0.0.0", port });
	app.log.info(`Web server running at ${address}`);
	if (process.env.ARCHIVE_NIGHTLY_PUBLICATION === "true") {
		if (config.mode !== "remote") {
			throw new Error(
				"Nightly publication requires ARCHIVE_PUBLISH_MODE=remote",
			);
		}
		scheduler = startScheduler(
			[
				{
					name: "Auto publish archive",
					entryPoint: createAutoPublishArchive({
						readStatus: () => readPublicationStatus(db, config),
						runner,
						log: app.log,
					}),
					frequency: "daily",
					time: "midnight",
					timeZone: "America/Los_Angeles",
				},
			],
			{ log: app.log },
		);
	}
};

start().catch(async (error: unknown) => {
	if (app !== undefined) {
		app.log.error(error);
		await app.close();
	} else {
		console.error("Unable to start archive backend", error);
		await close();
	}
	process.exit(1);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.once(signal, () => {
		void app?.close().catch(() => {
			process.exitCode = 1;
		});
	});
}

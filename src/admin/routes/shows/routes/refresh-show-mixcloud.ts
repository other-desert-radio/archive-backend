import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching, P } from "ts-pattern";
import { getAccountSession } from "../../../../auth/access.js";
import { isDatabaseId } from "../../../../utils/index.js";
import type { MixcloudRouteDependencies } from "../../mixcloud/index.js";
import { persistMixcloudDetails } from "../../mixcloud-imports/persist-mixcloud.js";
import type { TypedDatabase } from "../../types.js";
import type { RefreshShowMixcloudRoute } from "../types.js";

export const refreshShowMixcloudHandler =
	(
		database: TypedDatabase,
		mixcloud?: MixcloudRouteDependencies["integration"],
		auth?: MixcloudRouteDependencies["auth"],
	) =>
	async (
		request: FastifyRequest<RefreshShowMixcloudRoute>,
		reply: FastifyReply<RefreshShowMixcloudRoute>,
	) => {
		reply.header("Cache-Control", "no-store");
		if (!isMatching({ id: P.when(isDatabaseId) }, request.body)) {
			return reply.code(400).send({ error: "Validation error" });
		}

		const showId = request.body.id;
		request.log.info({ showId }, "[Show Mixcloud Refresh] started");
		try {
			const accessToken =
				auth && mixcloud
					? await mixcloud.store.getAccessToken(
							(await getAccountSession(auth, request)).user.id,
						)
					: undefined;
			const result = await database
				.transaction()
				.execute(async (transaction) => {
					const links = await transaction
						.selectFrom("mixcloud_import")
						.select("key")
						.where("show_id", "=", showId)
						.orderBy("id")
						.limit(2)
						.forUpdate()
						.execute();
					const [link] = links;
					if (!link) {
						return { status: "unlinked" } as const;
					}
					if (links.length > 1 || !mixcloud) {
						return { status: "unavailable" } as const;
					}
					const cloudcast = await mixcloud.client
						.getCloudcast(link.key, accessToken)
						.catch(() => undefined);
					if (!cloudcast) {
						return { status: "unavailable" } as const;
					}
					const details = await persistMixcloudDetails(transaction, cloudcast);
					return {
						status: "linked",
						...details,
						alias: cloudcast.name,
						tags: cloudcast.tags.map(({ name }) => name),
					} as const;
				});
			request.log.info(
				{ showId, status: result.status },
				"[Show Mixcloud Refresh] finished",
			);
			return reply.code(200).send(result);
		} catch {
			request.log.error({ showId }, "[Show Mixcloud Refresh] failed");
			return reply
				.code(500)
				.send({ error: "Unable to refresh linked Mixcloud show" });
		}
	};

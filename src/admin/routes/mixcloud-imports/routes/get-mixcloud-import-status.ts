import type { FastifyReply, FastifyRequest } from "fastify";
import {
	classifyMixcloudImport,
	isChangedMixcloudImport,
} from "../../../../utils/index.js";
import type { TypedDatabase } from "../../types.js";
import { decodedDjsExist, missingDjs } from "../dj-match-expressions.js";
import type {
	GetMixcloudImportStatusRoute,
	MixcloudImportStatus,
} from "../types.js";

export const getMixcloudImportStatusHandler =
	(database: TypedDatabase) =>
	async (
		request: FastifyRequest<GetMixcloudImportStatusRoute>,
		reply: FastifyReply<GetMixcloudImportStatusRoute>,
	) => {
		request.log.info(
			"[Mixcloud Status] loading -- /api/admin/mixcloud-import/status",
		);
		try {
			const rows = await database
				.selectFrom("mixcloud_import")
				.select([
					"show_id",
					"data_changed",
					"excluded_from_import",
					"derived_title",
					"derived_date",
					"decoded_djs",
					"parser_version",
					"parser_key",
					"date_source",
				])
				.select(decodedDjsExist)
				.select(missingDjs)
				.where((eb) =>
					eb.or([eb("show_id", "is", null), eb("data_changed", "=", true)]),
				)
				.orderBy("mixcloud_import.id")
				.execute();
			const refreshState = await database
				.selectFrom("mixcloud_refresh_state")
				.select("refreshed_at")
				.where("id", "=", 1)
				.executeTakeFirst();
			const status: MixcloudImportStatus = {
				...(refreshState?.refreshed_at
					? { last_refreshed_at: refreshState.refreshed_at.toISOString() }
					: {}),
				auto_parsed: 0,
				unparsable: 0,
				data_changed: 0,
				missing_djs: [],
			};
			const names = new Map<string, string>();
			for (const row of rows) {
				if (isChangedMixcloudImport(row)) status.data_changed++;
				const category = classifyMixcloudImport(row);
				if (category === undefined) continue;
				status[category]++;
				for (const name of row.missing_djs) {
					const trimmed = name.trim();
					const key = trimmed.toLowerCase();
					if (key && !names.has(key)) names.set(key, trimmed);
				}
			}
			status.missing_djs = [...names.values()].sort((a, b) =>
				a.localeCompare(b),
			);
			request.log.info(
				status,
				`[Mixcloud Status] loaded -- ${status.auto_parsed} ready, ${status.unparsable} need review, ${status.data_changed} changed`,
			);
			return status;
		} catch (error) {
			request.log.error(
				{ err: error },
				"[Mixcloud Status] failed -- /api/admin/mixcloud-import/status",
			);
			return reply.code(500).send({ error: "Internal Server Error" });
		}
	};

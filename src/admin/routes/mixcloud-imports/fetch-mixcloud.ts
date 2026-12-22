import { isMatching } from "ts-pattern";
import {
	createLoggedMixcloudFetch,
	mixcloudUrlForLog,
	readMixcloudSourceUrl,
} from "../../../mixcloud/index.js";
import { type MixcloudCloudcasts, PagePattern } from "./types.js";

/** Fetch the complete source JSON into request-local memory without writing files. */
export const fetchMixcloud = async (
	fetcher: typeof fetch = fetch,
	logger?: FastifyBaseLogger,
	environment: NodeJS.ProcessEnv = process.env,
): Promise<MixcloudCloudcasts> => {
	const loggedFetch = createLoggedMixcloudFetch(
		(url, options) => fetcher(url, options),
		() => logger,
	);
	const data: MixcloudCloudcasts["data"] = [];
	let url: string | undefined = readMixcloudSourceUrl(environment);
	const visited = new Set<string>();
	while (url) {
		const safeUrl = mixcloudUrlForLog(new URL(url)).toString();
		const pageNumber = visited.size + 1;
		const startedAt = Date.now();
		logger?.info(
			{ page: pageNumber, url: safeUrl },
			`[Mixcloud Refresh] fetching page ${pageNumber} -- url: ${safeUrl}`,
		);
		if (visited.has(url)) throw new Error("Repeated Mixcloud pagination URL");
		visited.add(url);
		const response = await loggedFetch(new URL(url), {
			signal: AbortSignal.timeout(30_000),
		});
		logger?.info(
			{
				page: pageNumber,
				url: safeUrl,
				status: response.status,
				elapsedMs: Date.now() - startedAt,
			},
			`[Mixcloud Refresh] page ${pageNumber} response -- status: ${response.status}, elapsed: ${Date.now() - startedAt}ms, url: ${safeUrl}`,
		);
		if (!response.ok) {
			throw new Error(
				`Mixcloud request failed -- status: ${response.status}, url: ${safeUrl}`,
			);
		}
		const page: unknown = await response.json();
		if (!isMatching(PagePattern, page)) {
			throw new Error(`Invalid Mixcloud page -- url: ${safeUrl}`);
		}
		data.push(...page.data);
		url = page.paging?.next || undefined;
		logger?.info(
			{
				page: pageNumber,
				count: page.data.length,
				total: data.length,
				next: url ? mixcloudUrlForLog(new URL(url)).toString() : undefined,
			},
			`[Mixcloud Refresh] page ${pageNumber} validated -- records: ${page.data.length}, total: ${data.length}, next: ${url ? mixcloudUrlForLog(new URL(url)).toString() : "none"}`,
		);
	}
	return { data };
};

import type { FastifyBaseLogger } from "fastify";

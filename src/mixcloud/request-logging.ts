import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import type { FastifyBaseLogger } from "fastify";

export type MixcloudLog = () =>
	| Pick<FastifyBaseLogger, "info" | "warn">
	| undefined;
type Transport = (url: URL, options: RequestInit) => Promise<Response>;
// Bun exposes disk paths as File.name even when FormData sets these wire filenames.
const uploadFilenames: Record<string, string> = {
	mp3: "show.mp3",
	picture: "cover.webp",
};
const redacted = "[REDACTED — present]";
const authField =
	/^(authorization|proxy-authorization|cookie|set-cookie|client_id|client_secret|access_token|refresh_token|id_token|code|state)$/i;

const redact = (value: unknown, secrets: readonly string[]): unknown => {
	if (typeof value === "string") {
		let text = value;
		for (const secret of secrets) {
			if (secret) {
				text = text
					.replaceAll(secret, redacted)
					.replaceAll(encodeURIComponent(secret), redacted);
			}
		}
		return text.replace(
			/((?:access_token|refresh_token|client_secret|authorization|code|state)["']?\s*[:=]\s*["']?)[^"'\s&,}<]+/gi,
			`$1${redacted}`,
		);
	}
	if (Array.isArray(value)) {
		return value.map((entry) => redact(entry, secrets));
	}
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, entry]) => [
				key,
				authField.test(key) ? redacted : redact(entry, secrets),
			]),
		);
	}
	return value;
};

export const mixcloudUrlForLog = (url: URL): URL => {
	const safe = new URL(url);
	safe.username = "";
	safe.password = "";
	for (const key of safe.searchParams.keys()) {
		if (authField.test(key)) safe.searchParams.set(key, redacted);
	}
	return safe;
};

export const logMixcloudAuthorization = (url: URL, log: MixcloudLog): void => {
	const safe = mixcloudUrlForLog(url);
	log()?.info(
		{
			event: "mixcloud.authorization_prepared",
			method: "GET",
			url: safe.toString(),
			query: Object.fromEntries(safe.searchParams),
			body: null,
		},
		"[Mixcloud] browser authorization prepared",
	);
};

/** Log outgoing fields without reading file contents or consuming provider responses. */
export const createLoggedMixcloudFetch =
	(
		fetcher: Transport,
		log: MixcloudLog,
		configuredSecrets: readonly string[] = [],
	): Transport =>
	async (url, options) => {
		const logger = log();
		if (!logger) return fetcher(url, options);
		const requestId = randomUUID();
		const startedAt = Date.now();
		const headers = new Headers(options.headers);
		const secrets = [...configuredSecrets];
		for (const [key, value] of url.searchParams) {
			if (authField.test(key)) secrets.push(value);
		}
		const authorization = headers.get("authorization");
		if (authorization)
			secrets.push(authorization, authorization.replace(/^Bearer\s+/i, ""));
		const safeUrl = mixcloudUrlForLog(url);
		const body =
			options.body instanceof FormData
				? Object.fromEntries(
						Array.from(options.body.entries(), ([key, value]) => [
							key,
							typeof value === "string"
								? value
								: {
										filename: uploadFilenames[key] ?? basename(value.name),
										contentType: value.type,
										bytes: value.size,
									},
						]),
					)
				: options.body instanceof URLSearchParams
					? Object.fromEntries(options.body)
					: (options.body ?? null);
		logger.info(
			{
				event: "mixcloud.request",
				requestId,
				method: options.method ?? "GET",
				url: safeUrl.toString(),
				query: redact(Object.fromEntries(url.searchParams), secrets),
				headers: redact(Object.fromEntries(headers), secrets),
				bodyType:
					options.body instanceof FormData ? "multipart/form-data" : undefined,
				body: redact(body, secrets),
			},
			"[Mixcloud] sending request",
		);
		try {
			const response = await fetcher(url, options);
			logger.info(
				{
					event: "mixcloud.response",
					requestId,
					status: response.status,
					elapsedMs: Date.now() - startedAt,
				},
				"[Mixcloud] received response",
			);
			return response;
		} catch (error) {
			logger.warn(
				{
					event: "mixcloud.failure",
					requestId,
					elapsedMs: Date.now() - startedAt,
					failure:
						error instanceof Error && error.name === "TimeoutError"
							? "timeout"
							: "network_error",
				},
				"[Mixcloud] request failed",
			);
			throw error;
		}
	};

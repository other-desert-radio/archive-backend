import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching, P } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../../auth/access.js";
import { sendFailure } from "../../send-failure.js";
import type {
	MixcloudRouteDependencies,
	MixcloudUploadResponse,
	UploadedShowConfirmation,
	UploadMixcloudRoute,
} from "../../types.js";
import { receiveUpload } from "./receive-upload.js";
import { recordUploadedShow } from "./upload-store.js";

/** The route owns auth and temporary files; provider transport lives in src/mixcloud/upload.ts. */
export const uploadMixcloudHandler =
	(
		auth: MixcloudRouteDependencies["auth"],
		integration: MixcloudRouteDependencies["integration"],
		database: MixcloudRouteDependencies["database"],
	) =>
	async (
		request: FastifyRequest<UploadMixcloudRoute>,
		reply: FastifyReply<UploadMixcloudRoute>,
	) => {
		const startedAt = Date.now();
		let directory: string | undefined;
		let stage = "connection";
		const contentLength = Number(request.headers["content-length"]);
		const requestBytes =
			Number.isSafeInteger(contentLength) && contentLength >= 0
				? contentLength
				: undefined;
		request.log.info(
			{ requestBytes },
			`[Mixcloud Upload] upload starting -- request bytes: ${requestBytes ?? "unknown"}`,
		);
		let status: 200 | 400 | 403 | 413 | 429 | 500 | 502 | 503 | 504 = 500;
		let success = false;
		let confirmation: UploadedShowConfirmation | undefined;
		let providerKey: string | undefined;
		let providerFailure:
			| Extract<MixcloudUploadResponse, { source: "mixcloud" }>
			| undefined;
		try {
			if (!integration) {
				request.log.warn(
					"[Mixcloud Upload] rejected -- integration is not configured",
				);
				return reply.code(503).send({ success: false });
			}
			const { user } = await getAccountSession(auth, request);
			const token = await integration.store.getAccessToken(user.id);
			if (!token) {
				request.log.warn(
					"[Mixcloud Upload] rejected -- no connected Mixcloud account",
				);
				return reply.code(403).send({ success: false });
			}
			stage = "temporary_storage";
			request.log.info("[Mixcloud Upload] opening temporary storage");
			directory = await mkdtemp(join(tmpdir(), "archive-mixcloud-upload-"));
			stage = "receive_media";
			const upload = await receiveUpload(request, join(directory, "audio.mp3"));
			if (!upload) status = 400;
			else {
				stage = "validate_selection";
				request.log.info(
					"[Mixcloud Upload] validating DJ and Special selection",
				);
				const djs =
					upload.draft.djs.length === 0
						? []
						: await database
								.selectFrom("djs")
								.select("id")
								.where("id", "in", upload.draft.djs)
								.execute();
				if (djs.length !== upload.draft.djs.length) {
					request.log.warn(
						"[Mixcloud Upload] rejected -- selected DJs do not exist",
					);
					throw Object.assign(new Error("Invalid selected DJs"), {
						statusCode: 400,
					});
				}
				if (upload.draft.special_id !== undefined) {
					const special = await database
						.selectFrom("specials")
						.select("id")
						.where("id", "=", upload.draft.special_id)
						.executeTakeFirst();
					if (!special) {
						request.log.warn(
							"[Mixcloud Upload] rejected -- selected special does not exist",
						);
						throw Object.assign(new Error("Invalid selected special"), {
							statusCode: 400,
						});
					}
				}
				stage = "provider_upload";
				const providerStartedAt = Date.now();
				request.log.info(
					{ hasImage: upload.imagePath !== undefined },
					"[Mixcloud Upload] sending MP3 and optional artwork to Mixcloud",
				);
				const result = await integration.client.upload(token, upload);
				request.log[result.success ? "info" : "warn"](
					{
						statusCode: result.statusCode,
						elapsedMs: Date.now() - providerStartedAt,
						...(result.failureStage === undefined
							? {}
							: { failureStage: result.failureStage }),
						...(result.providerStatus === undefined
							? {}
							: { providerStatus: result.providerStatus }),
						...(result.responseBody === undefined
							? {}
							: { responseBody: result.responseBody }),
					},
					result.providerStatus === undefined
						? `[Mixcloud Upload] no HTTP response from Mixcloud -- status: ${result.statusCode}`
						: `[Mixcloud Upload] Mixcloud responded -- HTTP ${result.providerStatus}`,
				);
				status = result.statusCode;
				if (!result.success) {
					providerFailure = {
						success: false,
						source: "mixcloud",
						...(result.providerStatus === undefined
							? {}
							: { providerStatus: result.providerStatus }),
						...(result.responseBody === undefined
							? {}
							: { responseBody: result.responseBody }),
						...(result.failureStage === undefined
							? {}
							: { failureStage: result.failureStage }),
					};
				}
				if (result.success) {
					stage = "record_pending";
					providerKey = result.key;
					request.log.info(
						{ key: providerKey },
						"[Mixcloud Upload] provider upload confirmed; recording pending show",
					);
					const pending = await recordUploadedShow(
						database,
						user.id,
						upload.draft,
						providerKey,
					);
					confirmation = {
						uploadId: pending.id,
						key: providerKey,
						url: `https://www.mixcloud.com${providerKey}`,
					};
					success = true;
					request.log.info(
						{ uploadId: pending.id },
						"[Mixcloud Upload] pending show recorded",
					);
				}
			}
		} catch (error) {
			if (isMatching(P.instanceOf(AccountError), error))
				return sendFailure(error, request, reply);
			if (isMatching({ statusCode: 400 }, error)) {
				status = 400;
				request.log.warn(
					{ stage },
					`[Mixcloud Upload] rejected -- HTTP 400, stage: ${stage}`,
				);
			} else if (isMatching({ statusCode: 413 }, error)) {
				status = 413;
				request.log.warn(
					{
						stage,
						requestBytes,
						statusCode: 413,
						reason: "multipart_limit_exceeded",
					},
					"[Mixcloud Upload] archive rejected the request -- HTTP 413, multipart limit exceeded",
				);
			} else {
				status = 500;
				request.log.error(
					{
						stage,
						requestBytes,
						errorCode: isMatching({ code: P.string }, error)
							? error.code
							: undefined,
						errorType: error instanceof Error ? error.name : typeof error,
					},
					`[Mixcloud Upload] failed -- stage: ${stage}`,
				);
			}
		} finally {
			// Finish cleanup before sending a response, including on invalid input or stream failure.
			if (directory !== undefined) {
				try {
					await rm(directory, { recursive: true, force: true });
					request.log.info("[Mixcloud Upload] temporary files removed");
				} catch {
					if (!success) status = 500;
					request.log.error("[Mixcloud Upload] temporary file cleanup failed");
				}
			}
		}
		request.log.info(
			{ statusCode: status, elapsedMs: Date.now() - startedAt },
			`[Mixcloud Upload] completed -- HTTP ${status}, elapsed: ${Date.now() - startedAt} ms`,
		);
		if (confirmation)
			return reply.code(200).send({ success: true, ...confirmation });
		if (providerFailure) return reply.code(status).send(providerFailure);
		return reply.code(status).send({
			success: false,
			...(providerKey
				? {
						uploaded: true,
						key: providerKey,
						url: `https://www.mixcloud.com${providerKey}`,
					}
				: {}),
		});
	};

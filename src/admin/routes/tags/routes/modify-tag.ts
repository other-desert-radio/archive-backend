import { isDeepStrictEqual } from "node:util";
import type { FastifyReply, FastifyRequest } from "fastify";
import { isMatching, match } from "ts-pattern";
import { AccountError, getAccountSession } from "../../../../auth/access.js";
import { transformTags } from "../../../../json-transformers/index.js";
import { isDatabaseId } from "../../../../utils/index.js";
import { clientDescription } from "../../../logging.js";
import type { MixcloudRouteDependencies } from "../../mixcloud/types.js";
import type { TypedDatabase } from "../../types.js";
import { coordinateTagRename } from "../coordinate-tag-rename.js";
import {
	normalizeModifyTagRequest,
	TagEditValidationError,
} from "../normalize-modify-tag-request.js";
import {
	readTagRenameRetry,
	signTagRenameRetry,
} from "../tag-rename-retry-token.js";
import type { ModifyTagRoute } from "../types.js";
import { ModifyTagApiRequestPattern } from "../types.js";

export const modifyTagHandler =
	(
		database: TypedDatabase,
		integration?: MixcloudRouteDependencies["integration"],
		auth?: MixcloudRouteDependencies["auth"],
	) =>
	async (
		request: FastifyRequest<ModifyTagRoute>,
		reply: FastifyReply<ModifyTagRoute>,
	) => {
		reply.header("Cache-Control", "no-store");
		request.log.info(
			{ client: clientDescription(request) },
			"[Tag Editing] started",
		);

		// STEP 1: Validate the request and normalize metadata before credential or provider access.
		if (!isMatching(ModifyTagApiRequestPattern)(request.body)) {
			request.log.warn("[Tag Editing] rejected -- invalid request shape");
			return reply.code(400).send({ error: "Validation error" });
		}
		const { id } = request.body;
		if (!isDatabaseId(id)) {
			return reply.code(404).send({ error: "Not Found" });
		}
		try {
			const normalized = normalizeModifyTagRequest(request.body);
			const input = request.body;
			const secret = auth?.options?.secret;
			let session: Awaited<ReturnType<typeof getAccountSession>> | undefined;
			let saved: ReturnType<typeof readTagRenameRetry>;
			// STEP 2: Reuse successes only for a signed, unexpired retry owned by this editor and edit.
			if (input.retryToken) {
				session = auth ? await getAccountSession(auth, request) : undefined;
				saved = secret
					? readTagRenameRetry({ token: input.retryToken, secret })
					: undefined;
				if (
					!saved ||
					saved.userId !== session?.user.id ||
					saved.tag.id !== id ||
					saved.expiresAt <= Date.now() ||
					!isDeepStrictEqual(normalizeModifyTagRequest(saved.edit), normalized)
				) {
					return reply.code(400).send({
						error:
							"Invalid, expired, or mismatched tag rename retry. Reload the tag and try again.",
					});
				}
			}
			// STEP 3: Check existence, old retry identity and duplicate names; save local-only edits here.
			let result = await database.transaction().execute(async (transaction) => {
				const target = await transaction
					.selectFrom("tags")
					.select(["id", "title", "mixcloud_key"])
					.where("id", "=", id)
					.executeTakeFirst();
				if (target === undefined) return { status: "missing" } as const;
				if (
					saved &&
					(saved.tag.title !== target.title ||
						saved.tag.mixcloud_key !== (target.mixcloud_key ?? undefined))
				) {
					return { status: "stale" } as const;
				}
				const duplicate = await match(normalized)
					.with({ edit_type: "review" }, () => false)
					.with(
						{ edit_type: "full_edit" },
						{ edit_type: "partial_edit" },
						async ({ values }) => {
							if (values.title === undefined) return false;
							const title = values.title;
							const others = await transaction
								.selectFrom("tags")
								.select("title")
								.where("id", "!=", id)
								.execute();
							return others.some(
								(tag) => tag.title.trim().toLowerCase() === title.toLowerCase(),
							);
						},
					)
					.exhaustive();
				if (duplicate) return { status: "duplicate" } as const;
				if (
					normalized.edit_type !== "review" &&
					normalized.values.title !== undefined &&
					normalized.values.title !== target.title
				) {
					return { status: "requires_sync", target } as const;
				}
				const tag = await transaction
					.updateTable("tags")
					.set(normalized.values)
					.where("id", "=", id)
					.returningAll()
					.executeTakeFirst();
				if (tag === undefined) return { status: "missing" } as const;
				return { status: "saved", tag } as const;
			});
			// STEP 4: Real renames use the coordinator; Rename anyway bypasses credentials and all provider access.
			if (result.status === "requires_sync") {
				if (input.edit_type === "review") {
					throw new Error("Review cannot rename a tag");
				}
				const { action, retryToken: _retryToken, ...edit } = input;
				let token: string | undefined;
				if (action !== "rename_anyway") {
					session ??= auth ? await getAccountSession(auth, request) : undefined;
					if (integration && session) {
						try {
							token = await integration.store.getAccessToken(session.user.id);
						} catch {
							request.log.warn(
								{ tagId: id },
								`[Tag Editing] credentials unavailable -- id: ${id}`,
							);
						}
					}
				}
				const outcome = await coordinateTagRename({
					database,
					logger: request.log,
					request: edit,
					action: action ?? "sync",
					client: integration?.client,
					token,
					confirmed: saved?.confirmed,
					confirmedForTag: {
						title: result.target.title,
						...(result.target.mixcloud_key === null
							? {}
							: { mixcloud_key: result.target.mixcloud_key }),
					},
				});
				// STEP 5: Partial failure keeps local fields unchanged and returns safe URLs plus signed retry state.
				if (outcome.status === "needs_attention") {
					if (!secret || !session) {
						return reply
							.code(500)
							.send({ error: "Unable to prepare tag rename retry." });
					}
					return reply.code(409).send({
						error:
							"Some Mixcloud updates need attention. The archive tag has not been renamed.",
						failures: outcome.failures,
						retryToken: signTagRenameRetry({
							state: {
								userId: session.user.id,
								tag: outcome.tag,
								edit,
								confirmed: outcome.confirmed,
							},
							secret,
						}),
					});
				}
				if (outcome.status === "not_found") {
					return reply.code(404).send({ error: "Not Found" });
				}
				if (outcome.status === "stale") {
					return reply
						.code(400)
						.send({ error: "The tag changed. Reload it before retrying." });
				}
				result = outcome;
			}
			if (result.status !== "saved") {
				const error =
					result.status === "missing"
						? "Not Found"
						: result.status === "stale"
							? "The tag changed. Reload it before retrying."
							: "Another tag already uses this title. Choose a different title.";
				request.log.warn(
					{ tagId: id },
					`[Tag Editing] rejected -- id: ${id}, reason: ${error}`,
				);
				return reply
					.code(result.status === "missing" ? 404 : 400)
					.send({ error });
			}
			// STEP 6: Return the existing tag response only after the local edit has committed.
			const [modified] = transformTags({ tags: [result.tag] });
			if (modified === undefined) throw new Error("Tag transformation failed");
			request.log.info(
				{ tagId: id, client: clientDescription(request) },
				`[Tag Editing] Tag saved -- id: ${id}, edit_type: ${request.body.edit_type}`,
			);
			return reply.code(200).send(modified);
		} catch (error) {
			if (error instanceof AccountError) {
				return reply.code(400).send({
					error: "Your session changed. Sign in again before renaming the tag.",
				});
			}
			if (
				error instanceof TagEditValidationError ||
				isMatching(
					{ code: "23505", constraint: "tags_normalized_title_unique" },
					error,
				)
			) {
				const message =
					error instanceof TagEditValidationError
						? error.message
						: "Another tag already uses this title. Choose a different title.";
				request.log.warn(
					{ tagId: id },
					`[Tag Editing] rejected -- id: ${id}, reason: ${message}`,
				);
				return reply.code(400).send({ error: message });
			}
			request.log.error(
				{
					errorName: error instanceof Error ? error.name : "Unknown",
					tagId: id,
				},
				`[Tag Editing] failed -- id: ${id}`,
			);
			return reply.code(500).send({ error: "Internal Server Error" });
		}
	};

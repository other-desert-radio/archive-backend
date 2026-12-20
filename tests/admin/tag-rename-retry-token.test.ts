import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
	readTagDeletionRetry,
	signTagDeletionRetry,
} from "../../src/admin/routes/tags/tag-deletion-retry-token.js";
import {
	readTagRenameRetry,
	signTagRenameRetry,
	type TagRenameRetryState,
} from "../../src/admin/routes/tags/tag-rename-retry-token.js";

const secret = "test-tag-rename-secret";
const state = {
	userId: "editor",
	tag: { id: 42, title: "Dub", mixcloud_key: "/genres/dub/" },
	edit: {
		id: 42,
		edit_type: "partial_edit",
		title: "Dubwise",
		color: "#123456",
	},
	confirmed: [{ showId: 7, cloudcastKey: "/odr/show/" }],
} satisfies Omit<TagRenameRetryState, "expiresAt">;

const signedBody = (body: string) =>
	`${body}.${createHmac("sha256", secret).update("archive:tag-rename-retry:v1:").update(body).digest("base64url")}`;
const signedPayload = (payload: unknown) =>
	signedBody(Buffer.from(JSON.stringify(payload)).toString("base64url"));

test("round-trips editor, old identity, entire proposed edit and successes with 15-minute expiry", () => {
	const start = Date.now();
	const saved = readTagRenameRetry({
		token: signTagRenameRetry({ state, secret }),
		secret,
	});
	expect(saved).toMatchObject(state);
	expect(saved?.expiresAt).toBeGreaterThanOrEqual(start + 15 * 60_000);
	expect(saved?.expiresAt).toBeLessThanOrEqual(Date.now() + 15 * 60_000);
});

test("retains the confirmed renamed identity through signed retries", () => {
	const retry = {
		...state,
		confirmed: [
			{
				showId: 7,
				cloudcastKey: "/odr/show/",
				renamedTag: {
					key: "/discover/dubwise/",
					url: "https://www.mixcloud.com/discover/dubwise/",
				},
			},
		],
	};
	expect(
		readTagRenameRetry({
			token: signTagRenameRetry({ state: retry, secret }),
			secret,
		}),
	).toMatchObject(retry);
});

test("preserves full-edit empty metadata and distinguishes omitted partial fields", () => {
	const full: Omit<TagRenameRetryState, "expiresAt"> = {
		...state,
		tag: { id: 42, title: "Dub" },
		confirmed: [],
		edit: {
			id: 42,
			edit_type: "full_edit",
			title: "Dubwise",
			color: "#123456",
			mixcloud_key: "",
			mixcloud_url: "",
		},
	};
	expect(
		readTagRenameRetry({
			token: signTagRenameRetry({ state: full, secret }),
			secret,
		}),
	).toMatchObject(full);
	const saved = readTagRenameRetry({
		token: signTagRenameRetry({ state, secret }),
		secret,
	});
	expect(saved?.edit).not.toHaveProperty("mixcloud_key");
	expect(saved?.edit).not.toHaveProperty("mixcloud_url");
});

test("rejects malformed tokens, tampering and wrong secrets", () => {
	const token = signTagRenameRetry({ state, secret });
	const [body, mac] = token.split(".");
	for (const invalid of [
		"",
		"bad",
		".",
		`${token}.extra`,
		`${body}.x`,
		`${body}.`,
		`${body}x.${mac}`,
		`${body}.${mac}x`,
	]) {
		expect(readTagRenameRetry({ token: invalid, secret })).toBeUndefined();
	}
	expect(readTagRenameRetry({ token, secret: "wrong" })).toBeUndefined();
});

test("changing the proposed edit invalidates the signature", () => {
	const token = signTagRenameRetry({ state, secret });
	const [, mac] = token.split(".");
	const body = Buffer.from(
		JSON.stringify({
			...state,
			edit: { ...state.edit, title: "Different" },
			expiresAt: Date.now() + 1000,
		}),
	).toString("base64url");
	expect(
		readTagRenameRetry({ token: `${body}.${mac}`, secret }),
	).toBeUndefined();
});

test.each([
	{ ...state, userId: "" },
	{ ...state, tag: { id: 0, title: "Dub" } },
	{ ...state, tag: { id: 42, title: 42 } },
	{ ...state, confirmed: [{ showId: 0, cloudcastKey: "/odr/show/" }] },
	{
		...state,
		confirmed: [{ showId: 7, cloudcastKey: "https://untrusted.test/" }],
	},
	{ ...state, expiresAt: "tomorrow" },
	{ ...state, edit: undefined },
	{ ...state, edit: { ...state.edit, id: 43 } },
	{ ...state, edit: { id: 42, edit_type: "review", reviewed: true } },
	{ ...state, edit: { ...state.edit, title: 42 } },
	{ ...state, edit: { id: 42, edit_type: "full_edit", title: "Dubwise" } },
])("rejects correctly signed invalid payload: %j", (invalid) => {
	expect(
		readTagRenameRetry({
			token: signedPayload({ expiresAt: Date.now() + 1000, ...invalid }),
			secret,
		}),
	).toBeUndefined();
});

test("rejects signed non-JSON payloads", () => {
	expect(
		readTagRenameRetry({
			token: signedBody(Buffer.from("not-json").toString("base64url")),
			secret,
		}),
	).toBeUndefined();
});

test("rename and deletion tokens cannot be used interchangeably", () => {
	const renameToken = signTagRenameRetry({ state, secret });
	const deletionToken = signTagDeletionRetry({ state, secret });
	expect(readTagDeletionRetry({ token: renameToken, secret })).toBeUndefined();
	expect(readTagRenameRetry({ token: deletionToken, secret })).toBeUndefined();
});

test("leaves expiry enforcement to the route, following the deletion token contract", () => {
	const expiresAt = Date.now() - 1000;
	expect(
		readTagRenameRetry({
			token: signedPayload({ ...state, expiresAt }),
			secret,
		})?.expiresAt,
	).toBe(expiresAt);
});

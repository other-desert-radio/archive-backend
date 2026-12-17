import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
	readTagDeletionRetry,
	signTagDeletionRetry,
} from "../../src/admin/routes/tags/tag-deletion-retry-token.js";

const secret = "test-tag-deletion-secret";
const state = {
	userId: "editor",
	tag: { id: 42, title: "House", mixcloud_key: "/genres/house/" },
	confirmed: [{ showId: 7, cloudcastKey: "/odr/show/" }],
};
const signedPayload = (payload: unknown) => {
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
	const mac = createHmac("sha256", secret)
		.update("archive:tag-deletion-retry:v1:")
		.update(body)
		.digest("base64url");
	return `${body}.${mac}`;
};
test("round-trips user, tag identity and successes with a 15-minute expiry", () => {
	const start = Date.now();
	const token = signTagDeletionRetry({ state, secret });
	const saved = readTagDeletionRetry({ token, secret });
	expect(saved).toMatchObject(state);
	expect(saved?.expiresAt).toBeGreaterThanOrEqual(start + 15 * 60_000);
	expect(saved?.expiresAt).toBeLessThanOrEqual(Date.now() + 15 * 60_000);
});
test("omitted remote identity round-trips", () => {
	const withoutKey = { ...state, tag: { id: 42, title: "House" } };
	expect(
		readTagDeletionRetry({
			token: signTagDeletionRetry({ state: withoutKey, secret }),
			secret,
		}),
	).toMatchObject(withoutKey);
});
test("rejects malformed tokens, tampering and wrong secrets", () => {
	const token = signTagDeletionRetry({ state, secret });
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
		expect(readTagDeletionRetry({ token: invalid, secret })).toBeUndefined();
	}
	expect(readTagDeletionRetry({ token, secret: "wrong" })).toBeUndefined();
});
test.each([
	{ ...state, userId: "" },
	{ ...state, tag: { id: 0, title: "House" } },
	{ ...state, tag: { id: 42, title: 42 } },
	{ ...state, confirmed: [{ showId: 0, cloudcastKey: "/odr/show/" }] },
	{
		...state,
		confirmed: [{ showId: 7, cloudcastKey: "https://untrusted.test/" }],
	},
	{ ...state, expiresAt: "tomorrow" },
])("rejects correctly signed invalid payload: %j", (invalid) => {
	const payload = { expiresAt: Date.now() + 1000, ...invalid };
	expect(
		readTagDeletionRetry({ token: signedPayload(payload), secret }),
	).toBeUndefined();
});
test("rejects correctly signed non-JSON payload", () => {
	const body = Buffer.from("not-json").toString("base64url");
	const mac = createHmac("sha256", secret)
		.update("archive:tag-deletion-retry:v1:")
		.update(body)
		.digest("base64url");
	expect(
		readTagDeletionRetry({ token: `${body}.${mac}`, secret }),
	).toBeUndefined();
});

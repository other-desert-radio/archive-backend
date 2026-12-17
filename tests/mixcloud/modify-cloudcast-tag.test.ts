import { expect, mock, test } from "bun:test";
import {
	type CloudcastTagChange,
	type MixcloudCloudcastDetails,
	type MixcloudEditResult,
	modifyCloudcastTag,
} from "../../src/mixcloud/index.js";

const key = "/odr/show/";
const token = "test-token";
const target = {
	key: "/discover/house/",
	name: "House",
	url: "https://mixcloud.com/discover/house/",
};
const other = {
	key: "/discover/jazz/",
	name: "Jazz",
	url: "https://mixcloud.com/discover/jazz/",
};
const cloudcast = (
	tags: MixcloudCloudcastDetails["tags"],
): MixcloudCloudcastDetails => ({
	key,
	url: "https://mixcloud.com/odr/show/",
	name: "Show",
	tags,
	created_time: "2026-10-26T12:00:00Z",
	updated_time: "2026-10-26T12:00:00Z",
	play_count: 0,
	pictures: { large: "image", "1024wx1024h": "image" },
	slug: "show",
	audio_length: 120,
});
const setup = (
	before = cloudcast([target, other]),
	after = cloudcast([other]),
	outcome: MixcloudEditResult = { success: true, key, providerStatus: 200 },
) => {
	const getCloudcast = mock(async () => before)
		.mockResolvedValueOnce(before)
		.mockResolvedValueOnce(after);
	const editCloudcast = mock(async () => outcome);
	const run = (
		tag: CloudcastTagChange["tag"] = {
			title: "House",
			mixcloud_key: target.key,
		},
	) =>
		modifyCloudcastTag({
			operation: { getCloudcast, editCloudcast },
			token,
			cloudcastKey: key,
			change: { operation: "delete", tag },
		});
	return { getCloudcast, editCloudcast, run };
};

test("deletes by key despite renamed archive title and preserves unrelated names", async () => {
	const { run, editCloudcast, getCloudcast } = setup();
	expect(await run({ title: "Renamed", mixcloud_key: target.key })).toEqual({
		status: "confirmed",
		cloudcast: cloudcast([other]),
	});
	expect(editCloudcast).toHaveBeenCalledWith(token, key, { tags: ["Jazz"] });
	expect(getCloudcast).toHaveBeenCalledWith(key, token);
	expect(getCloudcast).toHaveBeenCalledTimes(2);
});
test("falls back to normalized names without remote identity", async () => {
	const { run, editCloudcast } = setup();
	expect((await run({ title: " HOUSE " })).status).toBe("confirmed");
	expect(editCloudcast).toHaveBeenCalledWith(token, key, { tags: ["Jazz"] });
});
test("does not fall back to names when a remote key exists", async () => {
	const { run, editCloudcast, getCloudcast } = setup();
	expect(
		(await run({ title: "House", mixcloud_key: "/discover/another/" })).status,
	).toBe("confirmed");
	expect(editCloudcast).not.toHaveBeenCalled();
	expect(getCloudcast).toHaveBeenCalledTimes(1);
});
test("already absent tags succeed without writing", async () => {
	const before = cloudcast([other]);
	const { run, editCloudcast } = setup(before);
	expect(await run()).toEqual({ status: "confirmed", cloudcast: before });
	expect(editCloudcast).not.toHaveBeenCalled();
});
test("removing the final tag sends and verifies an empty replacement", async () => {
	const { run, editCloudcast } = setup(cloudcast([target]), cloudcast([]));
	expect((await run()).status).toBe("confirmed");
	expect(editCloudcast).toHaveBeenCalledWith(token, key, { tags: [] });
});
for (const tags of [
	[target, other],
	[],
	[other, { ...target, key: "/discover/new/", name: "New" }],
]) {
	test(`unexpected readback remains unconfirmed: ${tags.map((tag) => tag.name).join(",")}`, async () => {
		const { run } = setup(undefined, cloudcast(tags));
		expect(await run()).toEqual({ status: "unconfirmed" });
	});
}
test("preserves rate-limit details without retrying or reading again", async () => {
	const outcome = {
		success: false,
		reason: "rate_limited",
		providerStatus: 429,
		retryAfter: "60",
	} as const;
	const { run, editCloudcast, getCloudcast } = setup(
		undefined,
		undefined,
		outcome,
	);
	expect(await run()).toEqual({ status: "failed", outcome });
	expect(editCloudcast).toHaveBeenCalledTimes(1);
	expect(getCloudcast).toHaveBeenCalledTimes(1);
});
test.each(["timeout", "unexpected_response"] as const)(
	"confirms readback after %s",
	async (reason) => {
		const { run } = setup(undefined, undefined, { success: false, reason });
		expect((await run()).status).toBe("confirmed");
	},
);
test("initial read errors propagate without writing", async () => {
	const { run, getCloudcast, editCloudcast } = setup();
	getCloudcast.mockReset().mockRejectedValue(new Error("read failed"));
	await expect(run()).rejects.toThrow("read failed");
	expect(editCloudcast).not.toHaveBeenCalled();
});
test("readback errors propagate after the write", async () => {
	const { run, getCloudcast } = setup();
	getCloudcast
		.mockReset()
		.mockResolvedValueOnce(cloudcast([target, other]))
		.mockRejectedValueOnce(new Error("read failed"));
	await expect(run()).rejects.toThrow("read failed");
});

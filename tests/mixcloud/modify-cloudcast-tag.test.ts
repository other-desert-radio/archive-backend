import { test } from "bun:test";

test.todo("deletes by remote key while preserving unrelated tag names");
test.todo(
	"falls back to normalized names only when no remote key is available",
);
test.todo("an already absent tag is confirmed without a write");
test.todo("removing the final tag sends an empty replacement and verifies it");
test.todo("returns unconfirmed when readback does not match the replacement");
test.todo(
	"preserves provider failures and rate-limit details without retrying",
);
test.todo("checks readback after an ambiguous timeout or unexpected response");
test.todo(
	"propagates initial read failures and reports failed readback as unconfirmed",
);

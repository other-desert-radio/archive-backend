import { test } from "bun:test";

// TODO: Use MIXCLOUD_IMPORT_TEST_DATABASE_URL and an isolated schema.
test.todo(
	"resolves targets server-side and skips unlinked Shows, including URL-only Shows",
);
test.todo(
	"deletes the archive tag and current Show/DJ assignments after remote success",
);
test.todo("mixed outcomes retain the archive tag and report only failed Shows");
test.todo(
	"retry skips verified successes and processes remaining or newly linked targets",
);
test.todo("changed linkage invalidates a prior success");
test.todo(
	"rate limits stop further remote requests and retain pending targets",
);
test.todo("assignment changes during sync prevent premature local deletion");
test.todo(
	"Delete anyway removes all current assignments without remote requests",
);
test.todo("local-only deletion works without Mixcloud credentials");
test.todo("missing credentials produce per-Show failures for linked targets");
test.todo(
	"provider read errors surface as per-Show failures without leaking details",
);
test.todo(
	"unknown tags return not_found and local deletion failures propagate",
);

import { test } from "bun:test";

// TODO: Use MIXCLOUD_IMPORT_TEST_DATABASE_URL and an isolated schema, like the
// existing confirm-show-mixcloud-edit database tests; never use the archive DB.
test.todo(
	"confirms remote deletion and reconciles only the import tag snapshot",
);
test.todo("preserves newer stored tag changes using existing snapshot rules");
test.todo(
	"missing, changed, or ambiguous linkage returns stale without remote calls",
);
test.todo("unconfirmed and failed edits leave the import snapshot unchanged");
test.todo("an already absent remote tag succeeds without another write");
test.todo(
	"read and database errors propagate without deleting archive assignments",
);

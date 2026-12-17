import { test } from "bun:test";

test.todo(
	"round-trips user, tag identity, confirmed targets, and a 15-minute expiry",
);
test.todo(
	"rejects malformed tokens, tampered payloads and signatures, and wrong secrets",
);
test.todo("rejects signed payloads with invalid field types or provider keys");

import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

test("GET /api/hello returns the greeting", async () => {
  const res = await worker.fetch(new Request("https://x/api/hello"), { GREETING: "hi" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { message: "hi" });
});

test("non-GET on the API is rejected", async () => {
  const res = await worker.fetch(new Request("https://x/api/hello", { method: "POST" }), {});
  assert.equal(res.status, 405);
});

test("every response carries security headers", async () => {
  const res = await worker.fetch(new Request("https://x/nope"), {});
  assert.equal(res.status, 404);
  assert.match(res.headers.get("Content-Security-Policy"), /default-src 'self'/);
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
});

import assert from "node:assert/strict";
import test from "node:test";
import { modelKeyForEndpoint, sameModelEndpoint } from "../electron/model-credentials.js";
import type { AIModelQuery } from "../electron/types.js";

const saved: AIModelQuery = {
  aiProvider: "compatible", aiBaseUrl: "https://model.example/v1", aiApiKey: "fixture-saved",
};

test("retains the stored model key only for the same protocol and API base", () => {
  assert.equal(sameModelEndpoint({ ...saved, aiBaseUrl: " https://model.example/v1/ " }, saved), true);
  assert.equal(modelKeyForEndpoint({ ...saved, aiApiKey: "" }, saved), "fixture-saved");
  for (const next of [
    { ...saved, aiBaseUrl: "https://other.example/v1" },
    { ...saved, aiBaseUrl: "https://model.example/v2" },
    { ...saved, aiBaseUrl: "http://127.0.0.1:3425/v1" },
    { ...saved, aiProvider: "anthropic" as const },
  ]) {
    assert.equal(modelKeyForEndpoint({ ...next, aiApiKey: "" }, saved), "");
  }
});

test("uses a newly entered key, but never carries a key into keyless modes", () => {
  assert.equal(modelKeyForEndpoint({
    aiProvider: "compatible", aiBaseUrl: "https://other.example/v1", aiApiKey: " fixture-new ",
  }, saved), "fixture-new");
  for (const aiProvider of ["trial", "ollama"] as const) {
    assert.equal(modelKeyForEndpoint({ ...saved, aiProvider }, saved), "");
  }
});

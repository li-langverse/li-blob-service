import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SERVICE_NAME } from "./index.js";

describe("li-blob-service scaffold", () => {
  it("exports service name", () => {
    assert.equal(SERVICE_NAME, "li-blob-service");
  });
});

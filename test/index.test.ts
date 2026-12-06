import { test } from "node:test";
import assert from "node:assert/strict";
import * as api from "../src/index.js";

test("the package exports its version", () => {
  assert.match(api.VERSION, /^\d+\.\d+\.\d+$/);
});

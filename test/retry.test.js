import { describe, it } from "node:test";

import { AxiosError, AxiosHeaders } from "axios";
import { assert } from "chai";

import { withRetry } from "../src/retry.js";

/**
 * @param {number} status
 * @param {Record<string, string>} [headers]
 */
function httpError(status, headers = {}) {
  return new AxiosError(
    `Request failed with status code ${status}`,
    "ERR",
    undefined,
    undefined,
    {
      status,
      statusText: "",
      headers,
      config: { headers: new AxiosHeaders() },
      data: undefined,
    }
  );
}

describe("withRetry", () => {
  const cases = [
    {
      name: "returns immediately on success",
      errors: [],
      expected: { result: "ok", calls: 1, sleeps: [] },
    },
    {
      name: "retries 429 with exponential backoff",
      errors: [httpError(429), httpError(429)],
      expected: { result: "ok", calls: 3, sleeps: [2000, 4000] },
    },
    {
      name: "retries 5xx",
      errors: [httpError(503)],
      expected: { result: "ok", calls: 2, sleeps: [2000] },
    },
    {
      name: "honors Retry-After",
      errors: [httpError(429, { "retry-after": "5" })],
      expected: { result: "ok", calls: 2, sleeps: [5000] },
    },
    {
      name: "caps Retry-After at 60 seconds",
      errors: [httpError(429, { "retry-after": "3600" })],
      expected: { result: "ok", calls: 2, sleeps: [60_000] },
    },
    {
      name: "does not retry 404",
      errors: [httpError(404)],
      expected: { error: 404, calls: 1, sleeps: [] },
    },
    {
      name: "does not retry non-HTTP errors",
      errors: [new Error("boom")],
      expected: { error: "boom", calls: 1, sleeps: [] },
    },
    {
      name: "gives up after the last attempt",
      errors: Array.from({ length: 6 }, () => httpError(429)),
      expected: {
        error: 429,
        calls: 6,
        sleeps: [2000, 4000, 8000, 16_000, 32_000],
      },
    },
  ];

  for (const { name, errors, expected } of cases) {
    it(name, async () => {
      const pending = [...errors];
      let calls = 0;
      /** @type {number[]} */
      const sleeps = [];
      const fn = async () => {
        calls++;
        const error = pending.shift();
        if (error) {
          throw error;
        }
        return "ok";
      };
      const sleep = async (/** @type {number} */ ms) => {
        sleeps.push(ms);
      };

      /** @type {unknown} */
      let result;
      /** @type {unknown} */
      let error;
      try {
        result = await withRetry(fn, { sleep });
      } catch (error_) {
        error = error_;
      }

      if ("error" in expected) {
        const actual =
          error instanceof AxiosError
            ? error.response?.status
            : /** @type {Error} */ (error).message;
        assert.equal(actual, expected.error);
      } else {
        assert.equal(result, expected.result);
      }
      assert.equal(calls, expected.calls);
      assert.deepEqual(sleeps, expected.sleeps);
    });
  }
});

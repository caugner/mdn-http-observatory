import { setTimeout } from "node:timers/promises";

import axios from "axios";

const MAX_DELAY_SECONDS = 60;

/**
 * Call `fn`, retrying on HTTP 429 and 5xx responses.
 * Waits for `Retry-After` if present, otherwise backs off exponentially.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {object} [options]
 * @param {number} [options.attempts]
 * @param {(ms: number) => Promise<unknown>} [options.sleep]
 * @returns {Promise<T>}
 */
export async function withRetry(fn, { attempts = 6, sleep = setTimeout } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const response = axios.isAxiosError(error) ? error.response : undefined;
      const status = response?.status ?? 0;
      if (attempt >= attempts || (status !== 429 && status < 500)) {
        throw error;
      }
      const retryAfter = Number(response?.headers["retry-after"]);
      const seconds = Math.min(
        retryAfter > 0 ? retryAfter : 2 ** attempt,
        MAX_DELAY_SECONDS
      );
      console.warn(
        `Request failed with status ${status}, retrying in ${seconds}s (attempt ${attempt + 1}/${attempts})`
      );
      await sleep(seconds * 1000);
    }
  }
}

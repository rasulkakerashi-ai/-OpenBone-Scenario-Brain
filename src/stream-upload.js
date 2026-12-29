import { createWriteStream } from "node:fs";
import { unlink } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * Stream an incoming upload directly to disk without buffering the complete
 * file in RAM. If the byte limit is exceeded, continue draining the request
 * but stop writing, then remove the partial file so the caller can return 413.
 */
export async function writeLimitedUpload(readable, target, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new TypeError("maxBytes must be a positive safe integer.");
  }

  let size = 0;
  let exceeded = false;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      size += chunk.length;
      if (size > maxBytes) {
        exceeded = true;
        callback();
        return;
      }
      if (exceeded) {
        callback();
        return;
      }
      callback(null, chunk);
    }
  });

  try {
    await pipeline(readable, limiter, createWriteStream(target, { flags: "wx" }));
  } catch (error) {
    await unlink(target).catch(() => {});
    throw error;
  }

  if (exceeded || size === 0) {
    await unlink(target).catch(() => {});
  }

  return { size, exceeded };
}

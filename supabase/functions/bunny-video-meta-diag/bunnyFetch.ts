/**
 * Read-only Bunny Get Video — returns coded size + rotation only.
 * Never logs AccessKey or full payloads.
 */

import {
  LOG_PREFIX,
  extractBunnyCodedSizeAndRotation,
} from "./helpers.ts";

export type BunnyCodedMetaResult =
  | {
      ok: true;
      codedWidth: number | null;
      codedHeight: number | null;
      rotation: number | null;
    }
  | { ok: false; error: string };

export async function fetchBunnyCodedMeta(
  libraryId: string,
  apiKey: string,
  videoGuid: string,
): Promise<BunnyCodedMetaResult> {
  try {
    const response = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos/${videoGuid}`,
      {
        method: "GET",
        headers: {
          AccessKey: apiKey,
          Accept: "application/json",
        },
      },
    );

    if (!response.ok) {
      console.error(
        `${LOG_PREFIX} bunny GET status=${response.status} guid=${videoGuid}`,
      );
      return { ok: false, error: "bunny_fetch_failed" };
    }

    const data = (await response.json()) as Record<string, unknown>;
    const extracted = extractBunnyCodedSizeAndRotation(data);
    return { ok: true, ...extracted };
  } catch {
    console.error(`${LOG_PREFIX} bunny GET error guid=${videoGuid}`);
    return { ok: false, error: "bunny_fetch_failed" };
  }
}

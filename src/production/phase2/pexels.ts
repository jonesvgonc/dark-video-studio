import { createWriteStream, rmSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import type { Format } from "../../model.ts";
import { ffmpeg, fingerprint, probe } from "../io.ts";
import { cachedAssetAsync, zeroCost } from "../providers.ts";
import type { Store } from "../store.ts";

export const pexelsLicense = "https://www.pexels.com/license/";
const api = "https://api.pexels.com/v1/videos";
const maxDownload = 250 * 1024 * 1024;
const id = z.number().int().positive();
const pixels = z.number().int().positive().max(8192);
const siteUrl = z.url({ protocol: /^https$/, hostname: /^(www\.)?pexels\.com$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.port;
});
const fileIdentity = z.object({ id, width: pixels, height: pixels });
const videoIdentity = z.object({
  id, url: siteUrl.refine((value) => new URL(value).pathname.startsWith("/video/")),
  duration: z.number().positive(),
  user: z.object({ id, name: z.string().trim().min(1).max(200), url: siteUrl }),
});
const candidate = videoIdentity.extend({ file: fileIdentity });
const video = videoIdentity.extend({ video_files: z.array(z.unknown()) });
const videoFile = fileIdentity.extend({ file_type: z.literal("video/mp4"), link: z.string() });
export const pexelsQuery = z.string().trim().min(2).max(160);
export const pexelsSelection = z.object({ format: z.enum(["youtube", "shorts"]), candidate });
export type PexelsSelection = z.output<typeof pexelsSelection>;
export const pexelsSearch = z.object({
  scene: z.string(), format: pexelsSelection.shape.format, query: pexelsQuery,
  candidates: z.array(candidate.extend({ fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })),
});

export function stockFingerprint(scene: string, selection: PexelsSelection) {
  return fingerprint(["pexels-stock", scene, pexelsSelection.parse(selection)]);
}

function pexelsKey() {
  const key = process.env.PEXELS_API_KEY?.trim();
  if (!key) throw new Error("Set PEXELS_API_KEY to use the Pexels video API");
  return key;
}

async function apiRequest(path: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch(api + path, {
    headers: { Authorization: pexelsKey(), Accept: "application/json" }, redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403) throw new Error("Pexels rejected PEXELS_API_KEY (HTTP " + response.status + ")");
    if (response.status === 429) throw new Error("Pexels API rate limit reached. Retry after the quota resets.");
    throw new Error("Pexels API returned HTTP " + response.status);
  }
  return response.json() as Promise<unknown>;
}

function mediaUrl(value: string | URL) {
  const url = new URL(value);
  const host = url.hostname;
  const allowed = ["videos.pexels.com", "images.pexels.com", "player.vimeo.com", "vimeocdn.com"].includes(host) ||
    host.endsWith(".vimeocdn.com");
  if (!allowed || url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new Error("Unexpected Pexels video download host");
  }
  return url;
}

function mp4Files(item: z.output<typeof video>) {
  return item.video_files.flatMap((value) => {
    const parsed = videoFile.safeParse(value);
    if (!parsed.success) return [];
    try {
      mediaUrl(parsed.data.link);
      return [parsed.data];
    } catch { return []; }
  });
}

const orient = (format: Format) => format === "shorts" ? "portrait" : "landscape";
const shortEdge = (file: z.output<typeof fileIdentity>) => Math.min(file.width, file.height);

async function search(query: string, format: Format, count: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ query: pexelsQuery.parse(query), orientation: orient(format), per_page: String(count) });
  const result = await apiRequest("/search?" + params, signal);
  return z.object({ videos: z.array(z.unknown()) }).parse(result).videos;
}

export async function checkPexels(verify = false) {
  if (!process.env.PEXELS_API_KEY?.trim()) return { available: false, requirement: "PEXELS_API_KEY for the Pexels video API" };
  if (verify) {
    try { await search("nature", "youtube", 1); }
    catch (error) {
      return { available: false, requirement: error instanceof Error ? error.message : "Pexels API unavailable" };
    }
  }
  return { available: true, requirement: verify ? "Pexels video API accepted the configured key" : "PEXELS_API_KEY configured" };
}

export async function findPexelsClips(query: string, format: Format, scene: string, signal?: AbortSignal) {
  const videos = await search(query, format, 8, signal);
  const candidates = videos.flatMap((item) => {
    const parsed = video.safeParse(item);
    if (!parsed.success) return [];
    const files = mp4Files(parsed.data).filter((file) => shortEdge(file) >= 720 &&
      (format === "shorts" ? file.height > file.width : file.width > file.height));
    files.sort((a, b) => Math.abs(shortEdge(a) - 1080) - Math.abs(shortEdge(b) - 1080) ||
      shortEdge(b) - shortEdge(a) || a.id - b.id);
    if (!files[0]) return [];
    const selected = candidate.parse({ ...parsed.data, file: files[0] });
    return [{ ...selected, fingerprint: stockFingerprint(scene, { format, candidate: selected }) }];
  });
  return pexelsSearch.parse({ scene, format, query, candidates });
}

async function fetchVideo(url: URL, signal: AbortSignal) {
  for (let attempt = 0; attempt <= 4; attempt++) {
    const response = await fetch(url, { redirect: "manual", signal, headers: { Accept: "video/mp4" } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const next = response.headers.get("location");
      await response.body?.cancel();
      if (!next) throw new Error("Pexels video redirect has no destination");
      url = mediaUrl(new URL(next, url));
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > maxDownload) {
      await response.body?.cancel();
      throw new Error("Pexels video download unavailable or too large (HTTP " + response.status + ")");
    }
    return response.body;
  }
  throw new Error("Too many redirects for Pexels video");
}

async function* limitedChunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return;
      bytes += chunk.value.byteLength;
      if (bytes > maxDownload) throw new Error("Pexels video exceeds the 250 MiB download limit");
      yield chunk.value;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function importPexelsClip(
  store: Store, project: string, scene: string, selection: PexelsSelection, signal: AbortSignal,
) {
  store.requireApproval("stock", selection.format, stockFingerprint(scene, selection));
  const selected = selection.candidate;
  const { asset } = await cachedAssetAsync(store, project, "footage", "pexels",
    [1, selected, selection.format], "mp4", async (output) => {
      const item = video.parse(await apiRequest("/videos/" + selected.id, signal));
      const file = mp4Files(item).find(({ id }) => id === selected.file.id);
      if (!file || fingerprint(candidate.parse({ ...item, file })) !== fingerprint(selected)) {
        throw new Error("Pexels video metadata changed. Review video " + selected.id + " again.");
      }
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
      const raw = output + ".source.mp4";
      try {
        const body = await fetchVideo(mediaUrl(file.link), deadline);
        await pipeline(Readable.from(limitedChunks(body)), createWriteStream(raw), { signal: deadline });
        const source = probe(raw);
        const stream = source.streams.find(({ codec_type }) => codec_type === "video");
        if (!stream || stream.width !== file.width || stream.height !== file.height || !(Number(source.format?.duration) > 0)) {
          throw new Error("Downloaded file does not match the approved Pexels video");
        }
        const [width, height] = selection.format === "shorts" ? [1080, 1920] : [1920, 1080];
        ffmpeg(["-i", raw, "-map", "0:v:0", "-an", "-vf",
          "scale='min(iw," + width + ")':'min(ih," + height + ")':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
          "-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output]);
        signal.throwIfAborted();
      } finally {
        rmSync(raw, { force: true });
      }
      return { rights: {
        kind: "licensed", owner: selected.user.name, basis: "via Pexels",
        sourceUrl: selected.url, creatorUrl: selected.user.url, licenseUrl: pexelsLicense,
        commercialUse: true, derivativeUse: true,
      }, charge: zeroCost };
    });
  return asset;
}

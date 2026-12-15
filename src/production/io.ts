import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const workspace = resolve(process.env.DVS_WORKSPACE ?? root);
export const publicDir = join(workspace, "public");

export function fingerprint(value: unknown) {
  return sha256(JSON.stringify(value));
}

export function sha256(data: string | Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

export function hashFile(file: string) {
  const hash = createHash("sha256");
  const handle = openSync(file, "r");
  const chunk = Buffer.alloc(1024 * 1024);
  try {
    let bytes = readSync(handle, chunk);
    while (bytes > 0) {
      hash.update(chunk.subarray(0, bytes));
      bytes = readSync(handle, chunk);
    }
    return hash.digest("hex");
  } finally {
    closeSync(handle);
  }
}

export function fileMatches(file: string, digest: string) {
  return existsSync(file) && statSync(file).isFile() && hashFile(file) === digest;
}

export function treeFingerprint(directory: string): string {
  return fingerprint(readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const path = join(directory, entry.name);
      return [entry.name, entry.isDirectory() ? treeFingerprint(path) : hashFile(path)];
    }));
}

function artifactTemp(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  return join(dirname(file), "." + randomUUID() + extname(file));
}

function promoteArtifact(temporary: string, file: string) {
  if (!statSync(temporary).size) throw new Error("Empty artifact for " + file);
  renameSync(temporary, file);
}

export function produceFile<T>(file: string, produce: (temp: string) => T): T {
  const temporary = artifactTemp(file);
  try {
    const result = produce(temporary);
    promoteArtifact(temporary, file);
    return result;
  } finally {
    rmSync(temporary, { force: true });
  }
}

export async function produceFileAsync<T>(file: string, produce: (temp: string) => Promise<T>): Promise<T> {
  const temporary = artifactTemp(file);
  try {
    const result = await produce(temporary);
    promoteArtifact(temporary, file);
    return result;
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function writeJson(file: string, value: unknown) {
  const payload = JSON.stringify(value, null, 2) + "\n";
  if (existsSync(file) && readFileSync(file, "utf8") === payload) return;
  produceFile(file, (temp) => writeFileSync(temp, payload));
}

export function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function run(command: string, args: string[], live = false, env = process.env, stderr = false) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env,
    windowsHide: true,
    stdio: live ? "inherit" : "pipe",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(command + " exited with " + (result.status ?? result.signal) + "\n" + (result.stderr ?? ""));
  }
  return (stderr ? result.stderr : result.stdout) ?? "";
}

export function ffmpeg(args: string[]) {
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args]);
}

export function decodePcm(file: string, filter: string, sampleRate: number) {
  const result = spawnSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-i", file, "-af", filter,
    "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "pipe:1",
  ], { maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0 || result.stdout.length < 2 || result.stdout.length % 2) {
    throw new Error("FFmpeg could not decode narration. " + result.stderr.toString());
  }
  return result.stdout;
}

type Stream = {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  duration?: string;
  r_frame_rate?: string;
  sample_rate?: string;
  channels?: number;
  avg_frame_rate?:string;start_time?:string;channel_layout?:string;pix_fmt?:string;
  color_space?:string;color_transfer?:string;color_primaries?:string;
  tags?:Record<string,string>;side_data_list?:{rotation?:number}[];
};
export function probe(file: string) {
  return JSON.parse(run("ffprobe", [
    "-v", "error", "-show_entries", "format=duration,format_name:stream=codec_type,codec_name,width,height,duration,r_frame_rate,avg_frame_rate,sample_rate,channels,channel_layout,start_time,pix_fmt,color_space,color_transfer,color_primaries:stream_tags=rotate:stream_side_data=rotation",
    "-of", "json", file,
  ])) as { format?: { duration?: string; format_name?: string }; streams: Stream[] };
}

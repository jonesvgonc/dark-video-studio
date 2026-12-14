import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import type { DocumentaryProps, Format, Manifest } from "../model.ts";
import { type Brief } from "./editorial.ts";
import { fileMatches, fingerprint, hashFile, probe, produceFile, readJson, root, run, writeJson } from "./io.ts";
import { projectDirectory } from "./pipeline.ts";
import { copyCached } from "./providers.ts";
import type { Store } from "./store.ts";

type Prepared = { manifest: Manifest; file: string; srt: string };

const require = createRequire(import.meta.url);
const cliRoot = dirname(require.resolve("@remotion/cli/package.json"));

function remotion(args: string[]) {
  run(process.execPath, [join(cliRoot, "remotion-cli.js"), ...args], true);
}

function renderKey(project: Prepared, format: Format, revision: string) {
  return fingerprint([project.manifest, format, revision, hashFile(join(root, "package-lock.json")),
    hashFile(join(root, "remotion.config.ts"))]);
}

function outputDirectory(project: Prepared, format: Format) {
  return join(projectDirectory(project.manifest.projectId), format);
}

export function renderVideo(store: Store, project: Prepared, format: Format, revision: string, review: boolean) {
  const key = renderKey(project, format, revision);
  const directory = outputDirectory(project, format);
  const video = project.manifest.formats[format];
  const scale = review ? .5 : 1;
  const digest = review ? key : reviewFingerprint(project, format, revision);
  if (!review) store.requireApproval("render", format, digest);
  const file = review ? join(directory, "preview.mp4") : finalPath(project, format, digest);
  const receipt = review ? join(directory, "review.json") : file + ".json";
  const name = (review ? "preview:" : "render:") + format;

  return store.stage(name, [digest, scale], () => {
    const props = writeProps(project.manifest, directory, digest, review);
    produceFile(file, (output) => {
      remotion([
        "render", video.composition, output, "--props=" + props, "--codec=h264", "--audio-codec=aac",
        "--scale=" + scale, "--concurrency=3", "--log=warn",
        ...(review ? ["--crf=24", "--is-production=false"] : ["--crf=17"]),
      ]);
      const { streams, format: container } = probe(output);
      const image = streams.find(({ codec_type }) => codec_type === "video");
      const audio = streams.find(({ codec_type }) => codec_type === "audio");
      const duration = Number(container?.duration);
      if (image?.codec_name !== "h264" || audio?.codec_name !== "aac" ||
        image.width !== video.width * scale || image.height !== video.height * scale ||
        !Number.isFinite(duration) || Math.abs(duration - project.manifest.durationFrames / project.manifest.fps) > .085) {
        throw new Error("MP4 failed the stream, size or duration checks");
      }
    });
    writeJson(receipt, { key: digest, sha256: hashFile(file) });
    return { file, receipt };
  }, (result) => [result.file, result.receipt]);
}

function writeProps(manifest: Manifest, directory: string, key: string, review: boolean) {
  const file = join(directory, ".props", key + (review ? "-review.json" : "-final.json"));
  const props: DocumentaryProps = { manifest, review };
  writeJson(file, props);
  return file;
}

function readVerifiedReceipt(receipt: string, file: string, expectedKey: string, missing: string) {
  if (!existsSync(receipt)) throw new Error(missing);
  const result = readJson(receipt) as { key?: string; sha256?: string };
  if (result?.key !== expectedKey || typeof result.sha256 !== "string" || !fileMatches(file, result.sha256)) {
    throw new Error(missing);
  }
  return result.sha256;
}

export function reviewFingerprint(project: Prepared, format: Format, revision: string) {
  const key = renderKey(project, format, revision);
  const directory = outputDirectory(project, format);
  const sha = readVerifiedReceipt(join(directory, "review.json"), join(directory, "preview.mp4"), key,
    "Generate and review the current preview before requesting final render approval");
  return fingerprint([key, sha]);
}

function finalPath(project: Prepared, format: Format, digest: string) {
  return join(outputDirectory(project, format), "final-" + digest.slice(0, 16) + ".mp4");
}

export function makePackage(store: Store, brief: Brief, project: Prepared, format: Format, revision: string) {
  const directory = outputDirectory(project, format);
  const key = renderKey(project, format, revision);
  const thumb = store.stage("thumbnail:" + format, key, () => {
    const file = join(directory, "thumbnail.png");
    const portrait = format === "shorts";
    const props = writeProps(project.manifest, directory, key, true);
    produceFile(file, (output) => {
      remotion(["still", portrait ? "Thumbnail-Shorts" : "Thumbnail-YouTube", output,
        "--props=" + props, "--image-format=png", "--is-production=false", "--log=warn"]);
      const image = probe(output).streams[0];
      if (image?.codec_name !== "png" || image.width !== (portrait ? 1080 : 1280) ||
        image.height !== (portrait ? 1920 : 720)) throw new Error("Thumbnail failed the size or codec checks");
    });
    return file;
  }, (file) => [file]);

  const metadata = store.stage("metadata:" + format, [key, brief.summary, brief.tags], () => {
    const file = join(directory, "youtube.json");
    const pt = project.manifest.language === "pt-BR";
    const sources = project.manifest.sources.map(({ title, publisher, url }) => title + " · " + publisher + " — " + url);
    const credits = project.manifest.assets.flatMap(({ rights }) =>
      rights.kind === "licensed" ? [rights.owner + " · " + rights.basis + " — " + rights.licenseUrl] : []);
    const description = [
      brief.summary,
      pt ? "Ilustrações conceituais e narração sintetizada." : "Conceptual illustrations and synthesized narration.",
      (pt ? "Fontes consultadas" : "Sources") + "\n" + sources.join("\n"),
      ...(credits.length ? [(pt ? "Créditos" : "Credits") + "\n" + credits.join("\n")] : []),
    ].join("\n\n");
    const tags = [...new Set(format === "shorts" ? [...brief.tags, "Shorts"] : brief.tags)];
    if (description.length > 5000 || tags.join(",").length > 500) throw new Error("YouTube description or tags exceed the configured limits");
    writeJson(file, {
      title: project.manifest.title,
      description, tags, language: project.manifest.language, format,
      thumbnail: basename(thumb), subtitles: basename(project.srt),
    });
    return file;
  }, (file) => [file]);

  return { thumb, metadata };
}

export function publicationCandidate(store: Store, brief: Brief, project: Prepared, format: Format, revision: string) {
  const renderDigest = reviewFingerprint(project, format, revision);
  store.requireApproval("render", format, renderDigest);
  const video = finalPath(project, format, renderDigest);
  const sha = readVerifiedReceipt(video + ".json", video, renderDigest,
    "The approved final MP4 must be rendered and verified before publication review");
  const { thumb, metadata } = makePackage(store, brief, project, format, revision);
  const files = { video, thumb, metadata, subtitles: project.srt, manifest: project.file };
  const digests = Object.entries(files).map(([name, file]) => [name, name === "video" ? sha : hashFile(file)]);
  return { digest: fingerprint([renderDigest, digests]), files };
}

export function release(store: Store, project: Prepared, format: Format, candidate: ReturnType<typeof publicationCandidate>) {
  store.requireApproval("publish", format, candidate.digest);
  const directory = join(outputDirectory(project, format), "release-" + candidate.digest.slice(0, 16));
  return store.stage("release:" + format, candidate.digest, () => {
    const files = [
      [candidate.files.video, "video.mp4"],
      [candidate.files.thumb, "thumbnail.png"],
      [candidate.files.metadata, "youtube.json"],
      [candidate.files.subtitles, "subtitles.srt"],
      [candidate.files.manifest, "manifest.json"],
    ];
    for (const [from, name] of files) copyCached(from, join(directory, name));
    const receipt = join(directory, "release.json");
    writeJson(receipt, {
      status: "approved-for-manual-upload",
      fingerprint: candidate.digest,
      files: Object.fromEntries(files.map(([, name]) => [name, hashFile(join(directory, name))])),
    });
    return { directory, files: [...files.map(([, name]) => join(directory, name)), receipt] };
  }, ({ files }) => files);
}

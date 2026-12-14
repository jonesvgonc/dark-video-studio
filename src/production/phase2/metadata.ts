import {writeFileSync} from "node:fs";
import {join} from "node:path";
import type {Format, Manifest} from "../../model.ts";
import {produceFile, writeJson} from "../io.ts";
import type {Config} from "./config.ts";
import type {Research} from "./research.ts";

function disclosureText(language: Config["language"]) {
  return {pt: "A narração é sintetizada e as ilustrações conceituais estão identificadas no vídeo.",
    en: "Narration is synthetic and conceptual illustrations are identified in the video.",
    es: "La narración es sintética y las ilustraciones conceptuales están identificadas en the video."}[language];
}

function chapterTitle(scene: Manifest["scenes"][number], genericHeading: (heading: string) => boolean) {
  if (!genericHeading(scene.heading)) return scene.heading.trim();
  const spoken = scene.narration.join(" ").replace(/\s+/gu, " ").trim();
  const firstSentence = spoken.match(/^.{1,180}?(?:[.!?](?=\s|$)|$)/u)?.[0]?.trim() ?? spoken;
  if (!firstSentence) return "";
  if (firstSentence.length <= 58) return firstSentence;
  const words = firstSentence.split(/\s+/u);
  let title = "";
  for (const word of words) {
    const next = title ? `${title} ${word}` : word;
    if (next.length > 55) break;
    title = next;
  }
  return title ? `${title.replace(/[,:;—-]+$/u, "")}…` : `${firstSentence.slice(0, 55).trimEnd()}…`;
}

export function metadata(config: Config, manifest: Manifest,
  research: Pick<Research, "sources" | "warnings" | "decisions" | "excludedClaims" | "assessment">,
  format: Format, directory: string,
  generated?: { titles: string[]; intro: string; tags: string[]; thumbnailText: {title: string; subtitle: string} }) {
  const language = config.language;
  const prefix = { pt: "Como funciona", en: "How it works", es: "Cómo funciona" }[language];
  const question = { pt: "O que sabemos sobre", en: "What we know about", es: "Qué sabemos sobre" }[language];
  const titles = generated?.titles.length ? generated.titles.slice(0, 3).map((text) => text.slice(0, 98))
    : [config.topic, prefix + ": " + config.topic, question + " " + config.topic].map((text) => text.slice(0, 98));
  const byId = new Map(research.sources.map((source) => [source.id, source]));
  const channelProfile=config.youtubeMetadata.channelProfile?.snapshot;
  const channelData=channelProfile&&channelProfile.data&&typeof channelProfile.data==="object"&&!Array.isArray(channelProfile.data)
    ?channelProfile.data as Record<string,unknown>:{};
  const channelStrings=(value:unknown)=>Array.isArray(value)?value.filter((item):item is string=>typeof item==="string"&&Boolean(item.trim())):[];
  const used = new Set(manifest.scenes.flatMap(({ sourceIds }) => sourceIds));
  const references = [...used].map((id) => byId.get(id)).filter((source): source is Research["sources"][number] => Boolean(source));
  const hasReviewedResearch = research.assessment.status === "Sufficient" || research.assessment.status === "SufficientWithWarnings";
  const sourceReferences = references.length ? references : hasReviewedResearch ? research.sources : [];
  const genericHeading = (heading: string) => /^audio\s+scene\s+\d+$/iu.test(heading.trim());
  const sceneHeadings = manifest.scenes.map(({heading}) => heading).filter((heading) => !genericHeading(heading));
  const credits = manifest.assets.map(({ path, kind, provider, sha256, rights }) => ({ path, kind, provider, sha256, rights }));
  const licensedCredits = credits.flatMap(({ rights }) => rights.kind === "licensed"
    ? [[rights.owner, rights.basis, rights.sourceUrl, rights.creatorUrl, rights.licenseUrl].filter(Boolean).join(" · ")]
    : []);
  const chapters: {seconds: number; timestamp: string; title: string}[] = [];
  if (config.youtubeMetadata.includeChapters && manifest.production?.timelineActual) {
    const minimumSpacingSeconds = 75;
    let nextChapterAt = 0;
    for (const scene of manifest.scenes) {
      const seconds = Math.floor(scene.startFrame / manifest.fps);
      if (seconds < nextChapterAt) continue;
      const title = chapterTitle(scene, genericHeading);
      if (!title) continue;
      chapters.push({seconds, timestamp: String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0"), title});
      nextChapterAt = seconds + minimumSpacingSeconds;
    }
  }
  const disclosureRecommendation = disclosureText(language);
  const historicalDisclosure = manifest.scenes.some(({historicalReconstruction}) => historicalReconstruction)
    ? ({pt: "As cenas históricas são reconstruções visuais geradas por IA e não fotografias de arquivo.",
      en: "Historical scenes are AI-generated visual reconstructions, not archival photographs.",
      es: "Las escenas históricas son recreaciones visuales generadas por IA, no fotografías de archivo."}[language]) : "";
  const channelDisclosure=config.youtubeMetadata.includeDisclosure&&typeof channelData.disclosureText==="string"?channelData.disclosureText:"";
  const disclosure = config.youtubeMetadata.includeDisclosure ? [disclosureRecommendation,channelDisclosure].filter(Boolean).join("\n") : "";
  const includedHistoricalDisclosure = config.youtubeMetadata.includeDisclosure ? historicalDisclosure : "";
  const generatedIntro = generated?.intro && !/audio\s+scene\s+\d+/iu.test(generated.intro) ? generated.intro : "";
  const description = [
    generatedIntro || [config.topic, sceneHeadings.slice(0, 3).join(" / ")].filter(Boolean).join(" · "),
    disclosure, includedHistoricalDisclosure, chapters.map(({ timestamp, title }) => timestamp + " " + title).join("\n"),
    sourceReferences.map(({ title, url }) => title + " — " + url).join("\n"),
    licensedCredits.join("\n"),
    ...config.youtubeMetadata.descriptionBlocks,
    ...channelStrings(channelData.defaultDescriptionBlocks),
  ].filter(Boolean).join("\n\n");
  const tags = [...new Set([...(generated?.tags ?? []).filter((tag) => !/audio\s+scene\s+\d+/iu.test(tag)), config.topic, ...sceneHeadings.slice(0, 6),
    ...channelStrings(channelData.defaultTags),...channelStrings(channelData.hashtags),
    ...(format === "shorts" ? ["Shorts"] : [])])].slice(0, 30);
  const json = join(directory, "metadata.json");
  const descriptionPath = join(directory, "description.txt");
  const sources = join(directory, "sources.md");
  const thumbnailText = generated?.thumbnailText ?? {
    title: (config.thumbnail.text ?? config.cover.title ?? config.topic).slice(0, 42),
    subtitle: (config.cover.subtitle ?? ({pt: "DOCUMENTÁRIO", en: "DOCUMENTARY", es: "DOCUMENTAL"}[language])).slice(0, 32),
  };
  writeJson(json, { titles, description, tags, chapters, thumbnailText, sources: sourceReferences, credits,
    templates:{description:config.youtubeMetadata.descriptionTemplateId?{id:config.youtubeMetadata.descriptionTemplateId,version:config.youtubeMetadata.descriptionTemplateVersion}:undefined,
      channelProfile:config.youtubeMetadata.channelProfile?{id:config.youtubeMetadata.channelProfile.id,version:config.youtubeMetadata.channelProfile.version}:undefined,
      thumbnail:config.thumbnail.compositionTemplateId?{id:config.thumbnail.compositionTemplateId,version:config.thumbnail.compositionTemplateVersion}:undefined},
    disclosureRecommendation: [disclosureRecommendation, historicalDisclosure].filter(Boolean),
    research: {assessment: research.assessment, warnings: research.warnings, decisions: research.decisions,
      excludedClaims: research.excludedClaims.map(({fact, reason, conflictKey}) => ({factId: fact.id, reason, conflictKey}))},
    format, language });
  produceFile(descriptionPath, (output) => writeFileSync(output, description + "\n"));
  produceFile(sources, (output) => writeFileSync(output, [
    "# Sources", ...sourceReferences.map(({ title, publisher, url, accessedOn }) => "- [" + title + "](" + url + ") · " + publisher + " · " + accessedOn),
    "", "## Media rights", ...credits.map(({ kind, rights }) => "- " + kind + " · " + rights.owner + " · " +
      [rights.basis, ...(rights.kind === "licensed" ? [rights.sourceUrl, rights.creatorUrl, rights.licenseUrl] : [])]
        .filter(Boolean).join(" · ")),
  ].join("\n") + "\n"));
  return { json, description: descriptionPath, sources };
}

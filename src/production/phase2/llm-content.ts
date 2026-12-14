import { z } from "zod";
import type { Config } from "./config.ts";
import type { Draft } from "./research.ts";
import type { Llm } from "./adapters.ts";

export const youtubeMetadataSchema = z.strictObject({
  titles: z.array(z.string().trim().min(8).max(98)).min(1).max(3),
  intro: z.string().trim().min(20).max(300),
  tags: z.array(z.string().trim().min(2).max(40)).min(3).max(15),
  thumbnailText: z.strictObject({title: z.string().trim().min(8).max(42), subtitle: z.string().trim().min(4).max(36)}),
});
export type YouTubeMetadataCopy = z.infer<typeof youtubeMetadataSchema>;

export async function generateYouTubeMetadataCopy(config: Config, draft: Draft, llm: Llm, signal: AbortSignal) {
  const profile=config.youtubeMetadata.channelProfile?.snapshot;
  const channelContext=profile&&typeof profile.name==="string"&&profile.data&&typeof profile.data==="object"&&!Array.isArray(profile.data)
    ?{name:profile.name,data:profile.data}:undefined;
  const result = await llm.generate(JSON.stringify({
    task: "Create YouTube metadata for this documentary. Write natural title suggestions, search tags and concise thumbnail text in its language. Thumbnail text must complement the video title, not repeat the full title. The description intro should only describe the supplied script; do not invent facts, citations, URLs, sources or timestamps. If a user-authorized Channel Profile is supplied, use it only for channel identity, tone, and editorial preferences; do not invent creator biography or present profile statements as documentary facts.",
    topic: config.topic, language: config.language,
    sections: draft.sections.map(({ heading, paragraphs, facts }) => ({ heading, paragraphs, facts })),
    ...(channelContext?{channelProfile:channelContext}:{}),
  }), signal, z.toJSONSchema(youtubeMetadataSchema), { task: "metadataGeneration", maxOutputTokens: 768,
    systemInstruction: "Return only metadata values in the exact JSON schema. Keep thumbnail text brief and distinct from the title. Source references and chapters are added by the application only from reviewed sources and measured timeline data." });
  return { ...youtubeMetadataSchema.parse(result.output), usage: result.usage };
}

export const thumbnailTextSchema = z.strictObject({
  title: z.string().trim().min(8).max(42), subtitle: z.string().trim().min(4).max(36),
});
export type ThumbnailText = z.infer<typeof thumbnailTextSchema>;

export async function generateThumbnailText(config: Config, draft: Draft, llm: Llm, signal: AbortSignal) {
  const result = await llm.generate(JSON.stringify({
    task: "Write concise documentary thumbnail text in the requested language. Make it intriguing and accurate to the supplied topic and script headings. Do not add factual claims.",
    topic: config.topic, language: config.language, headings: draft.sections.map(({ heading }) => heading),
  }), signal, z.toJSONSchema(thumbnailTextSchema), { task: "thumbnailTextGeneration", maxOutputTokens: 2048,
    systemInstruction: "Return only the requested title and subtitle in the exact JSON shape." });
  return { ...thumbnailTextSchema.parse(result.output), usage: result.usage };
}

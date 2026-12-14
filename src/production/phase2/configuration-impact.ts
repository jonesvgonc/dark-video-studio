import type { ArtifactRecord, ArtifactType } from "./artifacts.ts";
import { isDeepStrictEqual } from "node:util";

const configFieldOutputs:Partial<Record<string,ArtifactType[]>>={
  language:["research","script","storyboard","narration-audio","subtitles","timeline","preview-video","final-video"],
  duration:["script","narration-audio","storyboard","timeline","preview-video","final-video"],
  audience:["script","storyboard","narration-audio","subtitles","youtube-titles","youtube-metadata"],
  style:["script","storyboard","visual-prompts","visual-assets","timeline","preview-video","final-video"],
  callToAction:["script","narration-audio","subtitles","timeline","preview-video","final-video"],
  renderAuthorization:["preview-video","final-video","production-package"],
  catalog:["research","script","storyboard","production-package"],
  inputs:["script","transcription","audio-alignment","storyboard","visual-prompts","visual-assets","subtitles","timeline","preview-video","final-video"],
  visualPromptParsing:["visual-prompts","visual-assets"],
  researchAssessment:["research","script","storyboard"],
  providers:["script","storyboard","visual-prompts","visual-assets","narration-audio","subtitles","preview-video","final-video"],
  ollamaEndpoint:["script","storyboard","visual-prompts","youtube-titles","youtube-metadata","preview-video","final-video"],
  ollamaModel:["script","storyboard","visual-prompts","youtube-titles","youtube-metadata","preview-video","final-video"],
  comfyuiEndpoint:["visual-assets","thumbnail","preview-video","final-video","production-package"],
  comfyuiCheckpoint:["visual-assets","thumbnail","preview-video","final-video","production-package"],
  voiceProfileRef:["narration-audio","transcription","subtitles","timeline","preview-video","final-video"],
  audioProcessingProfileRef:["narration-audio","subtitles","timeline","preview-video","final-video"],
  visualQualityPresetRef:["visual-assets","quality-report","preview-video","final-video"],
  scriptTemplate:["script","storyboard","visual-prompts","visual-assets","narration-audio","subtitles","preview-video","final-video"],
  videoTemplate:["timeline","preview-video","final-video","production-package"],
  visualSource:["visual-assets","timeline","preview-video","final-video","production-package"],
  narrationProcessing:["narration-audio","subtitles","timeline","preview-video","final-video"],
  narration:["narration-audio","transcription","audio-alignment","subtitles","timeline","preview-video","final-video"],
  audio:["narration-audio","timeline","preview-video","final-video","quality-report"],
  captions:["subtitles","timeline","preview-video","final-video"],
  visualBible:["visual-prompts","visual-assets","timeline","preview-video","final-video","production-package"],
  visualPromptPolicy:["visual-prompts","visual-assets","timeline","preview-video","final-video"],
  researchReviewPolicy:["research","script","storyboard","visual-prompts","visual-assets","narration-audio","subtitles","timeline","preview-video","final-video"],
  quality:["visual-assets","quality-report","preview-video","final-video"],
  audioProduction:["transcription","audio-alignment","storyboard","narration-audio","subtitles","timeline","preview-video","final-video"],
  thumbnail:["thumbnail","production-package"],
  youtubeMetadata:["youtube-titles","youtube-metadata","production-package"],
  fps:["timeline","preview-video","quality-report","final-video","production-package"],
};

/** Maps a configuration diff to the existing artifact dependency graph without mutating project state. */
export function analyzeProjectConfigImpact(current:Record<string,unknown>,next:Record<string,unknown>,artifacts:ArtifactRecord[]){
  const changedFields=[...new Set([...Object.keys(current),...Object.keys(next)])].filter((field)=>!isDeepStrictEqual(current[field],next[field]));
  const affectedOutputs=[...new Set(changedFields.flatMap((field)=>configFieldOutputs[field]??[]))];
  const availableArtifacts=artifacts.filter((item)=>item.generationStatus==="available"&&affectedOutputs.includes(item.type)).map((item)=>({
    id:item.id,type:item.type,path:item.path,dependencies:item.dependencies,
    affectedBy:changedFields.filter((field)=>configFieldOutputs[field]?.includes(item.type)),
  }));
  return {changedFields,affectedOutputs,availableArtifacts,
    artifactImpact:availableArtifacts.map(({id,type,dependencies,affectedBy})=>({artifactId:id,artifactType:type,changedFields:affectedBy,dependencyArtifactIds:dependencies}))};
}

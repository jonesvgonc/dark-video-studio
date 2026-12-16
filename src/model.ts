import type { Caption } from "@remotion/captions";
import type { VideoTemplate } from "./production/phase2/video-templates.ts";
import type { SubtitlePreset } from "./production/phase2/subtitle-quality.ts";

export const formats = {
  youtube: { width: 1920, height: 1080, composition: "Documentary-YouTube" },
  shorts: { width: 1080, height: 1920, composition: "Documentary-Shorts" },
} as const;

export type Format = keyof typeof formats;

export type Source = {
  id: string;
  title: string;
  publisher: string;
  url: string;
  reviewedOn: string;
};

export type Claim = { id: string; summary: string; sourceIds: string[]; origin?: "reviewed-research" | "user-provided-script" | "transcribed-audio" | "restored-project-script" };

export const motifs = ["record", "earth", "sound", "pulsars", "departure", "signal"] as const;
export type Motif = (typeof motifs)[number];

export type Scene = {
  id: string;
  heading: string;
  label: string;
  visual: Motif;
  direction: string;
  narration: string[];
  claimIds: string[];
  sourceIds: string[];
  stockId?: string;
  durationFrames: number;
  startFrame: number;
  transition: { type: "fade-through-black" | "crossfade" | "slide"; frames: number };
  visualAssetId?: string;
  visualAssetIds?: string[];
  camera?: "ken-burns" | "pan" | "zoom" | "parallax";
  animation?: string;
  concepts?: boolean;
  historicalReconstruction?: boolean;
  onScreen?: string;
  /** Audience-facing content explicitly authored or approved in the presentation editor. */
  presentation?: { title?: string; chapterTitle?: string; lowerThird?: string; information?: string;
    quote?: string; statistics?: string[]; source?: string };
  mediaClip?: {sourceStartFrame:number};
  quote?: string;
  statistics?: string[];
  sourceReference?: string;
};

export type TimedWord = { text: string; startMs: number; endMs: number };

export type Rights =
  | { kind: "original"; owner: string; basis: string }
  | {
      kind: "licensed";
      owner: string;
      basis: string;
      licenseUrl: string;
      sourceUrl?: string;
      creatorUrl?: string;
      commercialUse: true;
      derivativeUse: true;
    };

export type Asset = {
  id: string;
  kind: "image" | "footage" | "narration" | "music" | "effect";
  path: string;
  provider: string;
  sha256: string;
  rights: Rights;
  presentation?: {fit?: "cover" | "contain"; focalX?: number; focalY?: number; backgroundMode?: "solid" | "blurred";
    backgroundColor?: string; camera?: "static" | "zoom-in" | "zoom-out" | "pan-horizontal" | "pan-vertical" | "ken-burns" | "parallax";
    transition?: "hard-cut" | "crossfade" | "dissolve" | "fade" | "slide" | "fade-through-black"};
};

export type Manifest = {
  version: 1;
  projectId: string;
  title: string;
  language: string;
  fps: number;
  durationFrames: number;
  formats: typeof formats;
  sources: Source[];
  claims: Claim[];
  researchPolicy?: { mode: "required" | "optional" | "none"; factualClaimsRequireSources: boolean };
  script: string;
  scriptOrigin?: "generated" | "user-provided" | "transcribed-audio" | "existing-project";
  scenes: Scene[];
  assets: Asset[];
  narration: { assetId: string; provider: string; voice: string; cues: Caption[];
    model?: string; language?: string; narrationPreset?: string; strategy?: "scene" | "block" | "full-script" | "imported-audio";
    blockDurationSeconds?: number; blockIds?: string[] };
  sound: {
    musicAssetId: string;
    effects: { assetId: string; frame: number; durationFrames: number }[];
  };
  thumbnail: { title: string; subtitle: string };
  production?: {
    mixAssetId: string;
    theme: "archive" | "midnight";
    captions: { burn: boolean; highlight: boolean; fontScale: number; preset?: SubtitlePreset };
    words: TimedWord[];
    cover?: { typography: "serif" | "sans"; layout: "split" | "centered"; theme?: "archive" | "midnight";
      compositionPreset?: "editorial-split" | "centered-title" | "bold-bottom" | "minimalist" };
    timelineActual?: boolean;
    visualDisclosure?: string;
    videoTemplate?: VideoTemplate;
    visualAssetPolicy?: "ImportedAssetsOnly"|"HybridAssets"|"GeneratedAssetsOnly";
    visualOrdering?: "Sequential"|"Uniform"|"Semantic"|"Manual"|"Storyboard"|"Hybrid";
    visualAssetReport?: unknown;
    presenter?: {segments:import("./production/phase2/media-direction.ts").ResolvedSegment[];presenterAssetId:string};
  };
};

export type DocumentaryProps = {
  manifest: Manifest | null;
  review: boolean;
};

import { createHash } from "node:crypto";
import { hasPersonalExperience } from "./personal-experience.ts";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { workspace } from "../io.ts";
import type { Config } from "./config.ts";
import { createConfiguredLlm } from "./gemini-llm.ts";
import type { Llm } from "./adapters.ts";
import type { Draft, Research, ScriptSection } from "./research.ts";
import { resolveScriptCreatorProfile } from "./creator-profile-context.ts";
import { estimateCloudRequestTokens } from "./cloud-llm.ts";

export const hookTypes = ["opening-hook", "curiosity-gap", "question", "contradiction", "revelation", "anticipation",
  "narrative-tension", "reflection", "closing-hook", "next-video-teaser"] as const;
export const hookPolicies = ["none", "opening-only", "automatic", "fixed-intermediate-count", "section-based", "custom"] as const;
const identifier = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const safeText = z.string().trim().min(1).max(1800);

const sectionSchema = z.strictObject({
  id: identifier, name: safeText.max(100), purpose: safeText, required: z.boolean().default(true), repeatable: z.boolean().default(false),
  estimatedDurationSeconds: z.number().int().min(0).max(900).default(0), relativeDurationWeight: z.number().positive().max(100).default(1),
  minWords: z.number().int().nonnegative().max(5000).optional(), maxWords: z.number().int().positive().max(10000).optional(),
  minRepetitions: z.number().int().nonnegative().max(100).default(0), maxRepetitions: z.number().int().positive().max(100).optional(),
  generationInstructions: z.string().max(4000).default(""), transitionInstructions: z.string().max(1000).default(""),
  hookTypes: z.array(z.enum(hookTypes)).max(hookTypes.length).default([]),
  position: z.strictObject({first: z.boolean().default(false), last: z.boolean().default(false), before: z.array(identifier).default([]), after: z.array(identifier).default([])}).prefault({}),
});
const templateSchemaBase = z.strictObject({
  id: identifier, name: safeText.max(100), description: z.string().max(1600).default(""), version: z.number().int().positive().default(1),
  language: z.enum(["pt", "en", "es", "multi"]).default("multi"), targetAudience: z.string().max(300).default("general"),
  contentCategory: z.enum(["documentary", "opinion", "personal-experience", "tutorial", "top-10", "news-analysis", "storytelling", "shorts", "fiction", "custom"]).default("custom"),
  narrationStyle: z.string().max(300).default("documentary narration"), tone: z.string().max(300).default("clear and engaging"),
  defaultTargetDurationSeconds: z.number().int().min(15).max(7200).default(60), speakingRateWpm: z.number().int().min(60).max(260).default(135),
  pointOfView: z.enum(["first-person", "third-person", "flexible"]).default("third-person"), sections: z.array(sectionSchema).min(1).max(80),
  hooks: z.strictObject({policy: z.enum(hookPolicies).default("none"), openingTypes: z.array(z.enum(hookTypes)).max(hookTypes.length).default(["opening-hook"]),
    closingTypes: z.array(z.enum(hookTypes)).max(hookTypes.length).default([]),
    intermediateCount: z.number().int().min(0).max(20).default(0), intermediateTypes: z.array(z.enum(hookTypes)).max(hookTypes.length).default(["curiosity-gap", "anticipation"]),
    customInstructions: z.string().max(2500).default(""), customHooks: z.array(z.strictObject({type: z.enum(hookTypes), instruction: safeText,
      afterSectionId: identifier.optional()})).max(20).default([])}).prefault({}),
  cta: z.strictObject({opening: z.boolean().default(false), intermediate: z.boolean().default(false), closing: z.boolean().default(false),
    openingText: z.string().max(800).default(""), intermediateText: z.string().max(800).default(""), closingText: z.string().max(800).default(""),
    requestSubscription: z.boolean().default(false), commentQuestion: z.string().max(500).default(""), requestLikeAndShare: z.boolean().default(false),
    customPromotionalText: z.string().max(800).default(""), links: z.array(z.strictObject({label: safeText.max(80), url: z.url({protocol: /^https$/})})).max(12).default([]),
    intermediateAfterSectionIds: z.array(identifier).default([])}).prefault({}),
  customInstructions: z.string().max(8000).default(""), creatorInformation: z.string().max(4000).default(""),
  creatorProfileRef:z.strictObject({id:identifier,version:z.number().int().positive()}).optional(),
  researchRequirements: z.strictObject({mode: z.enum(["required", "optional", "none"]).default("optional"), factualClaimsRequireSources: z.boolean().default(false),
    minimumSources: z.number().int().nonnegative().max(100).default(0), instructions: z.string().max(2000).default("")}).prefault({}),
  outputFormatting: z.strictObject({includeSectionHeadings: z.boolean().default(true), includeEditorialAnnotations: z.boolean().default(true),
    includeSourceReferences: z.boolean().default(true), includeWordCounts: z.boolean().default(true)}).prefault({}),
});

export const scriptTemplateSchema = templateSchemaBase.superRefine((template, context) => {
  const ids = new Set<string>();
  template.sections.forEach((section, index) => {
    if (ids.has(section.id)) context.addIssue({code: "custom", path: ["sections", index, "id"], message: "Section IDs must be unique"});
    ids.add(section.id);
    if (section.minWords !== undefined && section.maxWords !== undefined && section.minWords > section.maxWords) {
      context.addIssue({code: "custom", path: ["sections", index, "maxWords"], message: "Section maxWords must be greater than or equal to minWords"});
    }
    if ((section.minRepetitions > 0 || section.maxRepetitions !== undefined) && !section.repeatable) {
      context.addIssue({code: "custom", path: ["sections", index, "repeatable"], message: "Repetition limits require a repeatable section"});
    }
    if (section.maxRepetitions !== undefined && section.minRepetitions > section.maxRepetitions) {
      context.addIssue({code: "custom", path: ["sections", index, "maxRepetitions"], message: "maxRepetitions must be greater than or equal to minRepetitions"});
    }
    if (section.position.first && index !== 0) context.addIssue({code: "custom", path: ["sections", index, "position", "first"], message: "A first-position section must be first"});
    if (section.position.last && index !== template.sections.length - 1) context.addIssue({code: "custom", path: ["sections", index, "position", "last"], message: "A last-position section must be last"});
  });
  template.sections.forEach((section, index) => [...section.position.before, ...section.position.after].forEach((id) => {
    if (!ids.has(id)) context.addIssue({code: "custom", path: ["sections", index, "position"], message: `Position constraint references unknown section ${id}`});
  }));
  if (template.hooks.policy === "fixed-intermediate-count" && template.hooks.intermediateCount < 1) {
    context.addIssue({code: "custom", path: ["hooks", "intermediateCount"], message: "Fixed-intermediate-count policy requires at least one hook"});
  }
  if (template.hooks.policy === "section-based" && !template.sections.some(({hookTypes: types}) => types.length)) {
    context.addIssue({code: "custom", path: ["hooks", "policy"], message: "Section-based policy requires hookTypes on at least one section"});
  }
  if (template.hooks.policy === "custom" && !template.hooks.customHooks.length && !template.hooks.customInstructions.trim()) {
    context.addIssue({code: "custom", path: ["hooks"], message: "Custom policy requires customHooks or customInstructions"});
  }
});
export type ScriptTemplate = z.output<typeof scriptTemplateSchema>;
export type ScriptTemplateInput = z.input<typeof templateSchemaBase>;

// Sources remain mandatory for news and explicitly factual documentary presets.
// Opinion and general explainer templates can use web context without making
// an empty verified-fact set a production gate.
const optionalResearchPresetIds = new Set([
  "technology-explained", "crazydev-opinion", "tutorial", "storytelling", "youtube-shorts", "top-10", "custom",
]);
export function effectiveResearchRequirements(template: ScriptTemplate) {
  if (optionalResearchPresetIds.has(template.id)) {
    return {...template.researchRequirements, mode: template.researchRequirements.mode === "none" ? "none" as const : "optional" as const,
      factualClaimsRequireSources: false, minimumSources: 0};
  }
  return template.researchRequirements;
}

const section = (id: string, name: string, purpose: string, options: Partial<z.input<typeof sectionSchema>> = {}) => ({id, name, purpose, ...options});
const base = (id: string, name: string, contentCategory: ScriptTemplate["contentCategory"], sections: ScriptTemplateInput["sections"], options: Partial<ScriptTemplateInput> = {}) =>
  scriptTemplateSchema.parse({id, name, contentCategory, sections, ...options});

export const presetTemplates: ScriptTemplate[] = [
  base("historical-documentary", "Historical Documentary", "documentary", [
    section("opening", "Opening", "Set the central historical question and hook the viewer.", {position: {first: true}}),
    section("context", "Context", "Establish time, place, actors and source-backed context."),
    section("development", "Main narrative", "Develop verified events and evidence in a coherent progression."),
    section("turning-point", "Turning point", "Explain a documented shift in the narrative."),
    section("legacy", "Meaning and legacy", "Reflect only on interpretations supported by sources."),
    section("conclusion", "Conclusion", "Resolve the documentary's central question.", {position: {last: true}}),
  ], {language: "pt", defaultTargetDurationSeconds: 600, hooks: {policy: "automatic", intermediateCount: 2},
    researchRequirements: {mode: "required", factualClaimsRequireSources: true, minimumSources: 2}}),
  base("mystery-documentary", "Mystery Documentary", "documentary", [section("opening", "Opening mystery", "Introduce a real, sourced mystery without promising an unsupported answer.", {position: {first: true}}),
    section("known-facts", "What is documented", "Separate verified facts from speculation."), section("investigation", "Investigation", "Compare evidence and credible interpretations."),
    section("resolution", "What evidence supports", "Resolve open questions to the degree the sources allow."), section("close", "Closing reflection", "State what remains unknown without false certainty.", {position: {last: true}})],
  {language: "pt", hooks: {policy: "automatic", intermediateCount: 2}, researchRequirements: {mode: "required", factualClaimsRequireSources: true}}),
  base("technology-explained", "Technology Explained", "documentary", [section("hook", "Opening", "Pose a clear technical question.", {position: {first: true}}),
    section("problem", "The problem", "Explain the need or constraint."), section("mechanism", "How it works", "Describe mechanisms accurately and accessibly."),
    section("tradeoffs", "Trade-offs", "Cover limits, risks and competing design choices."), section("close", "Takeaway", "Summarize what the technology does and does not do.", {position: {last: true}})],
  {language: "multi", hooks: {policy: "automatic", intermediateCount: 2}, researchRequirements: {mode: "optional", factualClaimsRequireSources: false}}),
  base("crazydev-opinion", "CrazyDev Opinion", "opinion", [section("opening-hook", "Opening hook", "Open with a direct, honest hook.", {position: {first: true}, hookTypes: ["opening-hook"]}),
    section("topic-introduction", "Topic introduction", "Name the topic and the question being considered."),
    section("creator-introduction", "Creator introduction", "Introduce the creator using only supplied creator information.", {required: false}),
    section("opening-cta", "Opening CTA", "Optional opening request. Omit unless enabled in CTA settings.", {required: false}),
    section("context", "Context", "Provide context from supplied information or reviewed evidence."),
    section("main-discussion", "Main discussion", "Present the opinion and distinguish it from established fact."),
    section("intermediate-hooks", "Intermediate hooks", "Add the configured number of narrative hooks at meaningful progression points.", {repeatable: true}),
    section("personal-experiences", "Personal experiences", "Use only anecdotes supplied by the creator; otherwise omit this section.", {required: false}),
    section("reflection", "Reflection", "Reflect on the argument without claiming invented biography."),
    section("conclusion", "Conclusion", "State the conclusion and its limits."),
    section("audience-question", "Audience question", "Ask a specific, open audience question.", {required: false}),
    section("closing-cta", "Closing CTA", "Optional closing request. Omit unless enabled in CTA settings.", {required: false, position: {last: true}})],
  {language: "pt", narrationStyle: "first-person opinion", pointOfView: "first-person", defaultTargetDurationSeconds: 480,
    hooks: {policy: "automatic", intermediateCount: 2, closingTypes: ["closing-hook"]}, cta: {closing: false}, creatorInformation: "",
    researchRequirements: {mode: "optional", factualClaimsRequireSources: false}}),
  base("personal-experience", "Personal Experience", "personal-experience", [section("opening", "Opening", "Introduce the experience using only user-provided facts.", {position: {first: true}}),
    section("background", "Background", "Explain only background supplied by the user."), section("experience", "Experience", "Tell the supplied first-person account faithfully."),
    section("reflection", "Reflection", "Offer a clearly labeled personal reflection."), section("close", "Conclusion", "Close without turning personal claims into universal facts.", {position: {last: true}})],
  {language: "multi", pointOfView: "first-person", researchRequirements: {mode: "none", factualClaimsRequireSources: false}}),
  base("tutorial", "Tutorial", "tutorial", [section("result", "Outcome", "State what the viewer will be able to do.", {position: {first: true}}),
    section("requirements", "Requirements", "List prerequisites and safety notes."), section("steps", "Steps", "Give ordered, actionable steps."),
    section("troubleshooting", "Troubleshooting", "Cover common problems and recovery."), section("recap", "Recap", "Summarize the procedure.", {position: {last: true}})],
  {language: "multi", researchRequirements: {mode: "optional", factualClaimsRequireSources: false}}),
  base("top-10", "Top 10", "top-10", [section("opening", "Opening", "Introduce the list criteria and scope.", {position: {first: true}}),
    section("items", "Ranked items", "Present ten sourced entries in descending or declared order.", {repeatable: true, minWords: 20,
      minRepetitions: 10, maxRepetitions: 10}),
    section("criteria", "Criteria and caveats", "Explain ranking criteria and limitations."), section("close", "Conclusion", "Summarize the list and invite discussion.", {position: {last: true}})],
  {language: "multi", defaultTargetDurationSeconds: 600, customInstructions: "Generate exactly ten ranked item entries in the repeatable items section. Each entry must cite its verified fact IDs; do not fabricate list entries.",
    researchRequirements: {mode: "optional", factualClaimsRequireSources: false}}),
  base("news-analysis", "News Analysis", "news-analysis", [section("what-happened", "What happened", "Summarize verified events and dates.", {position: {first: true}}),
    section("context", "Context", "Separate established context from new reporting."), section("perspectives", "Perspectives", "Attribute relevant positions to their sources."),
    section("unknowns", "What remains unknown", "Identify uncertainty and avoid speculation."), section("close", "What to watch", "Conclude with sourced developments to monitor.", {position: {last: true}})],
  {language: "multi", hooks: {policy: "section-based", intermediateCount: 0, intermediateTypes: ["question", "reflection"]}, sections: [
    section("what-happened", "What happened", "Summarize verified events and dates.", {position: {first: true}}),
    section("context", "Context", "Separate established context from new reporting.", {hookTypes: ["question"]}),
    section("perspectives", "Perspectives", "Attribute relevant positions to their sources."),
    section("unknowns", "What remains unknown", "Identify uncertainty and avoid speculation.", {hookTypes: ["reflection"]}),
    section("close", "What to watch", "Conclude with sourced developments to monitor.", {position: {last: true}})],
    researchRequirements: {mode: "required", factualClaimsRequireSources: true}}),
  base("storytelling", "Storytelling", "storytelling", [section("opening", "Opening", "Start at an engaging but truthful moment.", {position: {first: true}}),
    section("setup", "Setup", "Establish protagonist, goal and stakes from supplied material."), section("progression", "Progression", "Develop events and consequences."),
    section("turn", "Turning point", "Deliver a supported reveal or choice."), section("ending", "Ending", "Resolve the central narrative question.", {position: {last: true}})],
  {language: "multi", hooks: {policy: "automatic", intermediateCount: 2}, researchRequirements: {mode: "optional", factualClaimsRequireSources: false}}),
  base("youtube-shorts", "YouTube Shorts", "shorts", [section("hook", "Hook", "Make the topic clear and compelling immediately.", {position: {first: true}, hookTypes: ["opening-hook"]}),
    section("core", "Core idea", "Develop one concise idea with evidence or user-provided context."), section("payoff", "Payoff", "Deliver the conclusion without an unfulfilled promise.", {position: {last: true}})],
  {language: "multi", defaultTargetDurationSeconds: 45, hooks: {policy: "opening-only"}, researchRequirements: {mode: "optional", factualClaimsRequireSources: false}}),
  base("custom", "Custom", "custom", [section("opening", "Opening", "Introduce the subject.", {position: {first: true}}),
    section("main", "Main section", "Develop the requested content."), section("close", "Conclusion", "Conclude clearly.", {position: {last: true}})],
  {language: "multi", researchRequirements: {mode: "optional", factualClaimsRequireSources: false}}),
];

const databaseFile = join(workspace, ".studio", "script-templates.sqlite");
export class ScriptTemplateStore {
  private readonly db: DatabaseSync;
  constructor(file = databaseFile) {
    mkdirSync(dirname(file), {recursive: true});
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS script_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, current_version INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS script_template_versions (template_id TEXT NOT NULL, version INTEGER NOT NULL, document TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(template_id,version), FOREIGN KEY(template_id) REFERENCES script_templates(id));");
    this.db.exec("PRAGMA foreign_keys=ON");
    this.seed();
  }
  close() { this.db.close(); }
  private seed() {
    for (const item of presetTemplates) if (!this.db.prepare("SELECT id FROM script_templates WHERE id=?").get(item.id)) this.insert(item);
  }
  private insert(item: ScriptTemplate) {
    const timestamp = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO script_templates (id,name,current_version,active,created_at,updated_at) VALUES (?,?,1,1,?,?)").run(item.id, item.name, timestamp, timestamp);
      this.db.prepare("INSERT INTO script_template_versions (template_id,version,document,created_at) VALUES (?,1,?,?)").run(item.id, JSON.stringify({...item, version: 1}), timestamp);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  list(options:{includeArchived?:boolean}={}) {
    const rows=this.db.prepare("SELECT t.id,t.name,t.current_version AS version,t.active,t.created_at AS createdAt,t.updated_at AS updatedAt,v.document FROM script_templates t JOIN script_template_versions v ON v.template_id=t.id AND v.version=t.current_version WHERE t.active=1 OR ?=1 ORDER BY t.active DESC,t.name COLLATE NOCASE").all(options.includeArchived?1:0) as
      {id: string; name: string; version: number; active: number; createdAt: string; updatedAt: string;document:string}[];
    return rows.map(({document,...row})=>{const template=scriptTemplateSchema.parse(JSON.parse(document));return{...row,contentCategory:template.contentCategory,...(template.creatorProfileRef?{creatorProfileRef:template.creatorProfileRef}:{})};});
  }
  versions(id:string) {
    if(!this.db.prepare("SELECT id FROM script_templates WHERE id=?").get(id))throw new Error(`Template not found: ${id}`);
    return this.db.prepare("SELECT version,created_at AS createdAt FROM script_template_versions WHERE template_id=? ORDER BY version DESC").all(id) as {version:number;createdAt:string}[];
  }
  get(id: string, version?: number, includeArchived=false): ScriptTemplate | undefined {
    const row = version === undefined
      ? this.db.prepare("SELECT v.document FROM script_templates t JOIN script_template_versions v ON v.template_id=t.id AND v.version=t.current_version WHERE t.id=? AND (t.active=1 OR ?=1)").get(id,includeArchived?1:0)
      : this.db.prepare("SELECT document FROM script_template_versions WHERE template_id=? AND version=?").get(id, version);
    if (!row) return undefined;
    return scriptTemplateSchema.parse(JSON.parse(String((row as {document?: string}).document)));
  }
  create(raw: unknown) {
    const item = scriptTemplateSchema.parse({...raw as object, version: 1});
    if (this.db.prepare("SELECT id FROM script_templates WHERE id=?").get(item.id)) throw new Error(`Template ID already exists: ${item.id}`);
    this.insert(item);
    return item;
  }
  update(id: string, raw: unknown) {
    const current = this.get(id);
    if (!current) throw new Error(`Template not found: ${id}`);
    const next = scriptTemplateSchema.parse({...current, ...raw as object, id, version: current.version + 1});
    const timestamp = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO script_template_versions (template_id,version,document,created_at) VALUES (?,?,?,?)")
        .run(id, next.version, JSON.stringify(next), timestamp);
      this.db.prepare("UPDATE script_templates SET name=?,current_version=?,updated_at=? WHERE id=?")
        .run(next.name, next.version, timestamp, id);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return next;
  }
  reviseFromVersion(id:string, sourceVersion:number) {
    if(!Number.isInteger(sourceVersion)||sourceVersion<1)throw new Error("A positive historical template version is required");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const source=this.get(id,sourceVersion);
      if(!source)throw new Error(`Template version not found: ${id}@${sourceVersion}`);
      const row=this.list({includeArchived:true}).find(item=>item.id===id);
      if(!row||row.active!==1)throw new Error(`Active template not found: ${id}`);
      const current=this.get(id,undefined,true)!;
      const next=scriptTemplateSchema.parse({...source,id,version:current.version+1});
      const timestamp=new Date().toISOString();
      this.db.prepare("INSERT INTO script_template_versions (template_id,version,document,created_at) VALUES (?,?,?,?)")
        .run(id,next.version,JSON.stringify(next),timestamp);
      this.db.prepare("UPDATE script_templates SET name=?,current_version=?,updated_at=? WHERE id=?")
        .run(next.name,next.version,timestamp,id);
      this.db.exec("COMMIT");
      return next;
    } catch(error) { this.db.exec("ROLLBACK"); throw error; }
  }
  duplicate(id: string, newId: string, name: string) {
    const current = this.get(id);
    if (!current) throw new Error(`Template not found: ${id}`);
    return this.create({...current, id: newId, name, version: 1});
  }
  delete(id: string) {
    const result = this.db.prepare("UPDATE script_templates SET active=0,updated_at=? WHERE id=? AND active=1")
      .run(new Date().toISOString(), id);
    if (!Number(result.changes)) throw new Error(`Template not found: ${id}`);
  }
  restore(id:string) {
    const result=this.db.prepare("UPDATE script_templates SET active=1,updated_at=? WHERE id=? AND active=0").run(new Date().toISOString(),id);
    if(!Number(result.changes))throw new Error(`Archived template not found: ${id}`);
    return this.get(id)!;
  }
  import(raw: unknown) {
    const parsed = scriptTemplateSchema.parse(raw);
    if (this.db.prepare("SELECT id FROM script_templates WHERE id=?").get(parsed.id)) throw new Error(`Template ID already exists: ${parsed.id}; choose another ID or duplicate an existing template.`);
    return this.create({...parsed, version: 1});
  }
  export(id: string, version?: number) {
    const value = this.get(id, version);
    if (!value) throw new Error(`Template version not found: ${id}${version ? `@${version}` : ""}`);
    return value;
  }
  validate(raw: unknown) { return scriptTemplateSchema.parse(raw); }
}

export function resolveTemplate(id: string, version?: number) {
  const store = new ScriptTemplateStore();
  try {
    const template = store.get(id, version);
    if (!template) throw new Error(`Template not found: ${id}${version ? `@${version}` : ""}`);
    return template;
  } finally { store.close(); }
}

type GeneratedSection = {templateSectionId: string; heading: string; narration: string[]; factIds: string[]};
type GeneratedHook = {type: typeof hookTypes[number]; text: string; afterSectionId?: string; questionId?: string};
type GeneratedQuestion = {id: string; question: string; openedInSectionId: string; resolvedInSectionId: string; resolutionSummary: string};
type StructuredTemplateScript = {template: ScriptTemplate; hooks: {opening?: GeneratedHook; intermediate: GeneratedHook[]; closing?: GeneratedHook};
  narrativeQuestions: GeneratedQuestion[]; cta: {spoken: {placement: "opening" | "intermediate" | "closing"; text: string; sectionId?: string}[];
    links: ScriptTemplate["cta"]["links"]}; sections: {id: string; heading: string; narration: string[]; spokenText: string; factIds: string[];
    sourceIds: string[]; hookAnnotations: string[]}[]; cleanNarration: string; factualReview: {researchUsed: boolean; warnings: string[]}};
export type TemplateScriptResult = {draft: Draft; structured: StructuredTemplateScript; warnings: string[];creatorProfileReference?:{id:string;version:number}};

function languageLine(language: Config["language"], kind: "subscribe" | "like-share" | "comment") {
  const lines = {
    pt: {subscribe: "Se este conteúdo foi útil, inscreva-se no canal.", "like-share": "Deixe seu like e compartilhe com quem possa se interessar.", comment: "O que você pensa sobre este tema? Conte nos comentários."},
    en: {subscribe: "If this was useful, subscribe to the channel.", "like-share": "Leave a like and share this with someone who may find it useful.", comment: "What do you think about this topic? Share your view in the comments."},
    es: {subscribe: "Si este contenido te resultó útil, suscríbete al canal.", "like-share": "Deja tu me gusta y comparte este contenido.", comment: "¿Qué opinas sobre este tema? Cuéntalo en los comentarios."},
  };
  return lines[language][kind];
}
const wordCount = (text: string) => text.trim().split(/\s+/u).filter(Boolean).length;
function splitNarrationSentences(line:string){
  const abbreviationSentinel="\uE000";
  return line.replace(/\bU\.S\./giu,`U${abbreviationSentinel}S${abbreviationSentinel}`)
    .split(/(?<=[.!?])\s+/u).map((text)=>text.replaceAll(abbreviationSentinel,".").trim()).filter(Boolean);
}
export function textContainsNarrationSentence(text:string,sentence:string){return splitNarrationSentences(text).includes(sentence);}
const narrationMetaPatterns:RegExp[]=[
  /\bfactIdsListedInNarrationIdsList\b/iu,
  /\b(?:return|output|respond with)\s+(?:only\s+)?(?:valid\s+)?(?:JSON|the schema)\b/iu,
  /\btemplateSectionId\b|\bsourceIds\b|\bclaimIds\b/iu,
  /["'](?:heading|narration|factIds|sourceIds)["']\s*:/iu,
  /\b(?:exact|assigned|approved|verified) fact IDs\b/iu,
  /\b(?:as an AI|language model)\b/iu,
];
export function productionMetaNarrationSentences(narration:string[]){
  return narration.flatMap((paragraph)=>splitNarrationSentences(paragraph)).filter((sentence)=>narrationMetaPatterns.some((pattern)=>pattern.test(sentence)));
}
export function removeUnsupportedSentences(narration:string[],claims:string[],protectedText:ReadonlySet<string>=new Set()){
  const sentences=narration.flatMap(splitNarrationSentences);
  const removed:string[]=[];const matchedClaims=new Set<string>();const protectedClaims=new Set<string>();const protectedMatches:{claim:string;sentence:string}[]=[];const kept=sentences.filter((sentence)=>{
    const normalized=sentence.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
    const matched=claims.filter((claim)=>{
      const tokens=claim.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim().split(/\s+/u);
      const months=new Set(["january","february","march","april","may","june","july","august","september","october","november","december"]);
      const nonSpecific=new Set(["the","a","an","and","or","of","to","in","by","at","from","for","with","on","this","that","it","is","was","were","be","has","have"]);
      const exactDate=tokens.length===2&&months.has(tokens[0]!)&&/^(?:\d{1,2}|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twentyfirst|twentysecond|twentythird|twentyfourth|twentyfifth|twentysixth|twentyseventh|twentyeighth|twentyninth|thirtieth|thirtyfirst)$/u.test(tokens[1]!);
      const specificTwoWordClaim=tokens.length===2&&tokens.every((token)=>!nonSpecific.has(token));
      if(tokens.length<(exactDate||specificTwoWordClaim?2:3))return false;
      const width=exactDate||specificTwoWordClaim?2:Math.min(tokens.length,6);
      return Array.from({length:tokens.length-width+1},(_,index)=>tokens.slice(index,index+width).join(" ")).some((phrase)=>normalized.includes(phrase));
    });
    if(matched.length){for(const claim of matched)matchedClaims.add(claim);
      if(protectedText.has(sentence)){for(const claim of matched){protectedClaims.add(claim);protectedMatches.push({claim,sentence});}return true;}
      removed.push(sentence);return false;}return true;
  });
  return {narration:kept,removed,matchedClaims:[...matchedClaims],protectedClaims:[...protectedClaims],protectedMatches};
}
export function validatorReasonRepeatsSupportingEvidence(claim:string,reason:string){
  if(!/\bcontradicts?\b/iu.test(reason)||!/\bf\d+\s+(?:which\s+)?(?:explicitly\s+)?states?\b/iu.test(reason))return false;
  const normalize=(text:string)=>text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim().split(/\s+/u).filter(Boolean);
  const stop=new Set(["the","a","an","and","or","of","to","in","by","at","from","for","with","on","this","that","it","is","was","were","be","has","have","while","stationed"]);
  const compact=(text:string)=>normalize(text).filter((word)=>!stop.has(word)).join(" ");
  const claimWords=compact(claim);const reasonWords=compact(reason);
  return Boolean(claimWords&&reasonWords.includes(claimWords));
}
export function validatorReasonIsStyleOnly(reason:string){
  if(/\b(?:unsupported|not supported|does not support|doesn't support|not explicitly stated|lacks evidence)\b/iu.test(reason))return false;
  return /\b(?:matches the text, so it is supported|date format is non[- ]standard|formatting issue|non[- ]standard date format)\b/iu.test(reason);
}
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function selectResearchFacts<T extends {id:string;motif:string}>(facts:T[],coverageAreas:{factIds:string[]}[],limit:number):T[]{
  if(facts.length<=limit)return facts;
  const byId=new Map(facts.map((fact)=>[fact.id,fact]));
  const selected=new Set<string>();
  for(const area of coverageAreas){
    if(selected.size>=limit)break;
    const representative=area.factIds.find((id)=>byId.has(id)&&!selected.has(id));
    if(representative)selected.add(representative);
  }
  const remaining=facts.filter(({id})=>!selected.has(id));
  const budget=limit-selected.size;
  if(budget>0&&remaining.length){
    const groups=new Map<string,T[]>();
    for(const fact of remaining)groups.set(fact.motif,[...(groups.get(fact.motif)??[]),fact]);
    const allocations=[...groups].map(([motif,rows])=>({motif,rows,exact:budget*rows.length/remaining.length,
      count:Math.floor(budget*rows.length/remaining.length)}));
    let unallocated=budget-allocations.reduce((sum,item)=>sum+item.count,0);
    allocations.sort((a,b)=>(b.exact-b.count)-(a.exact-a.count));
    for(const item of allocations)if(unallocated>0){item.count++;unallocated--;}
    for(const item of allocations){
      for(let index=0;index<item.count;index++){
        const position=item.count===1?item.rows.length-1:Math.round(index*(item.rows.length-1)/(item.count-1));
        const fact=item.rows[position];if(fact)selected.add(fact.id);
      }
    }
  }
  return facts.filter(({id})=>selected.has(id));
}

function retentionPlan(template: ScriptTemplate, sections: GeneratedSection[], opening: GeneratedHook | undefined, hooks: GeneratedHook[],
  closing: GeneratedHook | undefined, questions: GeneratedQuestion[]) {
  const ids = sections.map(({templateSectionId}) => templateSectionId);
  const allHooks = [...(opening ? [opening] : []), ...hooks, ...(closing ? [closing] : [])];
  const uniqueHooks = new Set(allHooks.map(({text}) => text.trim().normalize("NFD").toLocaleLowerCase()));
  if (uniqueHooks.size !== allHooks.length) throw new Error("Retention hooks contain repeated wording; regenerate with distinct, natural hooks.");
  const expectedOpening = ["opening-only", "automatic", "fixed-intermediate-count", "section-based"].includes(template.hooks.policy) ||
    (template.hooks.policy === "custom" && template.hooks.openingTypes.length > 0);
  if (expectedOpening !== Boolean(opening)) throw new Error(`Template hook policy ${template.hooks.policy} has an invalid opening-hook count.`);
  const expectedIntermediate = template.hooks.policy === "none" || template.hooks.policy === "opening-only" ? 0
    : template.hooks.policy === "fixed-intermediate-count" ? template.hooks.intermediateCount
      : template.hooks.policy === "automatic" ? template.hooks.intermediateCount || Math.max(1, Math.floor((sections.length - 1) / 3))
        : template.hooks.policy === "section-based" ? sections.filter(({templateSectionId}) =>
          template.sections.find(({id}) => id === templateSectionId)?.hookTypes.some((type) => type !== "opening-hook" && type !== "closing-hook")).length
          : template.hooks.customHooks.filter(({type}) => type !== "opening-hook" && type !== "closing-hook").length;
  if (hooks.length !== expectedIntermediate) throw new Error(`Template requires ${expectedIntermediate} intermediate hook(s), received ${hooks.length}.`);
  const requiresClosing = template.hooks.closingTypes.length > 0 || template.hooks.customHooks.some(({type}) => type === "closing-hook");
  if (requiresClosing !== Boolean(closing)) throw new Error("Template closing-hook configuration does not match the generated closing hook.");
  for (const hook of [...(opening ? [opening] : []), ...hooks, ...(closing ? [closing] : [])]) {
    if (hook.questionId && !questions.some(({id}) => id === hook.questionId)) throw new Error(`Hook references an untracked narrative question: ${hook.questionId}`);
  }
  for (const hook of hooks) {
    if (!hook.afterSectionId || !ids.includes(hook.afterSectionId)) throw new Error(`Retention hook references an absent section: ${hook.afterSectionId ?? "(missing)"}`);
    if (hook.type === "opening-hook" || hook.type === "closing-hook") throw new Error("Intermediate hooks cannot use opening-hook or closing-hook types.");
  }
  const sectionIndex = new Map(ids.map((id, index) => [id, index]));
  for (const question of questions) {
    const open = sectionIndex.get(question.openedInSectionId);
    const resolved = sectionIndex.get(question.resolvedInSectionId);
    if (open === undefined || resolved === undefined || resolved <= open || !question.resolutionSummary.trim()) {
      throw new Error(`Narrative question '${question.id}' must resolve in a later section with an explanation.`);
    }
  }
  const orderIndex = new Map(template.sections.map(({id}, index) => [id, index]));
  const generatedOrder = sections.map(({templateSectionId}) => templateSectionId);
  if (generatedOrder.some((id, index) => index > 0 && orderIndex.get(id)! < orderIndex.get(generatedOrder[index - 1]!)!)) {
    throw new Error("Generated sections do not follow the selected template's required order.");
  }
  for (const item of template.sections) for (const before of item.position.before) {
    if (generatedOrder.includes(item.id) && generatedOrder.includes(before) && generatedOrder.indexOf(item.id) >= generatedOrder.indexOf(before)) {
      throw new Error(`Position constraint violated: ${item.id} must precede ${before}.`);
    }
  }
  for (const item of template.sections) for (const after of item.position.after) {
    if (generatedOrder.includes(item.id) && generatedOrder.includes(after) && generatedOrder.indexOf(item.id) <= generatedOrder.indexOf(after)) {
      throw new Error(`Position constraint violated: ${item.id} must follow ${after}.`);
    }
  }
  return {opening, intermediate: hooks, closing};
}

export function templateInputIssues(config:Config,template:ScriptTemplate,sourceScript?:string):string[]{
  const personalMaterial=[config.scriptTemplate.creatorInformation,template.creatorInformation,sourceScript].some(hasPersonalExperience)
    || Boolean(config.scriptTemplate.creatorProfileRef||template.creatorProfileRef);
  return template.contentCategory==="personal-experience"&&!personalMaterial
    ?[`O template '${template.name}' precisa de um relato pessoal fornecido pelo usuário. Descreva uma experiência concreta em primeira pessoa ou selecione outro template, como Storytelling.`]:[];
}

export async function generateTemplateScript(config: Config, template: ScriptTemplate, research: Research | undefined,
  signal: AbortSignal, override?: Llm, sourceScript?: string): Promise<TemplateScriptResult> {
  const creatorContext=resolveScriptCreatorProfile(config,template);
  config=creatorContext.config;
  const researchRequirements=effectiveResearchRequirements(template);
  template={...template,researchRequirements};
  if (researchRequirements.mode === "required" && !research) throw new Error(`Template '${template.name}' requires validated research before script generation.`);
  const creatorInformation = config.scriptTemplate.creatorInformation || template.creatorInformation;
  const personalMaterialAvailable = Boolean(creatorInformation.trim() || config.scriptTemplate.instructions.trim() || sourceScript?.trim());
  const inputIssues=templateInputIssues(config,{...template,creatorProfileRef:undefined},
    sourceScript);
  if(template.contentCategory==="personal-experience"&&!hasPersonalExperience(creatorInformation)&&!hasPersonalExperience(sourceScript))
    inputIssues.push("O relato pessoal precisa incluir uma experiência concreta em primeira pessoa.");
  if(inputIssues.length)throw new Error(`Template '${template.name}' requires user-provided personal experience details before generation. ${inputIssues.join(" ")}`);
  if (researchRequirements.mode === "required" && research && research.sources.length < researchRequirements.minimumSources) {
    throw new Error(`Template '${template.name}' requires at least ${researchRequirements.minimumSources} source(s); found ${research.sources.length}.`);
  }
  const sections = template.sections.filter((item) => item.required ||
    ((item.id === "personal-experiences" || item.id === "creator-introduction") && personalMaterialAvailable) ||
    (item.id === "opening-cta" && template.cta.opening) || (item.id === "closing-cta" && template.cta.closing) ||
    (item.id === "audience-question" && Boolean(template.cta.commentQuestion.trim())));
  const allFacts = research?.narrativeFacts ?? [];
  const excludedFactIds = new Set(research?.excludedClaims.map(({fact}) => fact.id) ?? []);
  const eligibleFacts = allFacts.filter(({id}) => !excludedFactIds.has(id));
  // The preferred count is a selection hint. Longer scripts can draw on the
  // rest of the already reviewed registry without requiring additional facts.
  const preferredFactCount = Math.max(config.researchAssessment.preferredFactCount,
    Math.min(100,Math.ceil(config.duration/20)));
  const facts = selectResearchFacts(eligibleFacts,research?.coverageAreas??[],preferredFactCount);
  const expectedIntermediate = template.hooks.policy === "fixed-intermediate-count" ? template.hooks.intermediateCount
    : template.hooks.policy === "automatic" ? template.hooks.intermediateCount || Math.max(1, Math.floor((sections.length - 1) / 3))
      : template.hooks.policy === "section-based" ? sections.filter(({hookTypes: types}) => types.some((type) => type !== "opening-hook" && type !== "closing-hook")).length
        : template.hooks.policy === "custom" ? template.hooks.customHooks.filter(({type}) => type !== "opening-hook" && type !== "closing-hook").length : 0;
  const responseSchema = z.strictObject({
    sections: z.array(z.strictObject({templateSectionId: z.enum(sections.map(({id}) => id) as [string, ...string[]]),
      heading: safeText.max(120), narration: z.array(safeText.max(2000)).max(12), factIds: z.array(identifier).max(100)})).min(1).max(100),
    openingHook: z.strictObject({type: z.enum(hookTypes), text: safeText.max(500), questionId: identifier.optional()}).optional(),
    closingHook: z.strictObject({type: z.enum(hookTypes), text: safeText.max(500), questionId: identifier.optional()}).optional(),
    intermediateHooks: z.array(z.strictObject({type: z.enum(hookTypes), text: safeText.max(500), afterSectionId: identifier, questionId: identifier.optional()})).max(20),
    narrativeQuestions: z.array(z.strictObject({id: identifier, question: safeText.max(500), openedInSectionId: identifier,
      resolvedInSectionId: identifier, resolutionSummary: safeText.max(1000)})).max(40),
  });
  const llm = override ?? createConfiguredLlm(config);
  if (!llm) throw new Error(`Template '${template.name}' needs a configured text-generation provider. No script was generated.`);
  const generationWarnings:string[]=[];
  const language = config.language;
  const selectedSourceIds = new Set(facts.flatMap(({sourceIds}) => sourceIds));
  const selectedContext = (research?.supportingContext ?? []).filter(({sourceIds}) => sourceIds.some((id) => selectedSourceIds.has(id)));
  const relevantSources = (research?.sources ?? []).filter(({id}) => selectedSourceIds.has(id)).map(({id,title,publisher,url}) => ({id,title,publisher,url}));
  const selectedFactsNote = allFacts.length > facts.length
    ? `The reviewed research has ${allFacts.length} claims; ${facts.length} verified claims were selected across its narrative motifs for this script. Use only the evidence supplied here; unused research remains preserved in the project.`
    : allFacts.length ? "Use the supplied reviewed evidence where relevant." : researchRequirements.factualClaimsRequireSources
      ? "No reviewed claims are available; do not generate unsupported factual content." : "No reviewed claims are required for this content type; use the topic and unverified search leads as editorial background.";
  const prompt = {task: "Generate an original script following this saved, versioned template. Preserve the user's requested meaning if a source script is supplied. Do not expose production directions as spoken narration.",
    topic: config.topic, language, targetAudience: template.targetAudience || config.audience, targetDurationSeconds: config.scriptTemplate.targetDurationSeconds ?? template.defaultTargetDurationSeconds,
    speakingRateWpm: config.scriptTemplate.speakingRateWpm ?? template.speakingRateWpm, pointOfView: template.pointOfView,
    narrationStyle: template.narrationStyle, tone: template.tone, contentCategory: template.contentCategory,
    orderedSections: sections.map(({id,name,purpose,required,repeatable,estimatedDurationSeconds,relativeDurationWeight,minWords,maxWords,
      generationInstructions,transitionInstructions,hookTypes,position}) => ({id,name,purpose,required,repeatable,estimatedDurationSeconds,
        relativeDurationWeight,minWords,maxWords,generationInstructions,transitionInstructions,hookTypes,position})),
    hookConfiguration: template.hooks, ctaConfiguration: template.cta,
    customInstructions: [template.customInstructions, researchRequirements.instructions, config.scriptTemplate.instructions].filter(Boolean),
    creatorInformation, sourceScriptToRevise: sourceScript,
    supportedEvidence: facts.map(({id, heading, copy, sourceIds}) => ({id, heading: heading[language], evidence: copy[language], sourceIds})),
    supportingContext: selectedContext.map(({id,title,copy,sourceIds}) => ({id,title,context:copy[language],sourceIds})),
    sourceReferences: relevantSources,
    unverifiedSearchResults: researchRequirements.factualClaimsRequireSources ? [] : (research?.candidates ?? []).slice(0,12).map(({title,url,excerpt}) =>
      ({title,url,excerpt:excerpt.slice(0,700),verification:"unverified search lead; do not cite as a verified source"})),
    approvedDisputedClaims: (research?.approvedDisputedClaims ?? []).filter(({sourceIds}) => sourceIds.some((id) => selectedSourceIds.has(id))
      ).map(({id,heading,copy,sourceIds}) => ({id,heading:heading[language],supportedApproximation:copy[language],sourceIds})),
    excludedClaims: (research?.excludedClaims ?? []).map(({fact,reason,conflictKey}) => ({id:fact.id,reason,conflictKey,sourceIds:fact.sourceIds})),
    researchWarnings: research?.warnings ?? [], conflictDecisions: (research?.decisions ?? []).map(({key,strategy,rationale,approvedClaimId,excludedFactIds}) =>
      ({key,strategy,rationale,approvedClaimId,excludedFactIds})),
    evidenceSelection: selectedFactsNote,
    schemaInstructions: {requiredIntermediateHookCount: expectedIntermediate, hookPlacement: "Choose placements at meaningful narrative transitions; never use fixed time intervals.",
      narrativeQuestions: "Track every curiosity gap, suspense question or promised reveal and resolve it in a later section. Do not make misleading promises.",
      factuality: researchRequirements.factualClaimsRequireSources
        ? "Every factual section must cite supplied factIds and invent no facts, dates, quotations, biographies, URLs or sources."
        : "This is not a news or historical fact-checking script. Use available web search results as background context, but treat them as unverified leads, do not invent or cite sources, avoid precise dates and numbers unless present in user material or reviewed evidence, and distinguish general explanation from opinion."}};
  const generationSystemInstruction = config.providers.llm === "ollama"
    ? `Follow the template. Return only schema JSON with each required section once. Narration fields must contain only words meant to be spoken to viewers; never narrate instructions, schema fields, JSON keys, fact ID rules, citations-as-data, or this prompt. ${researchRequirements.factualClaimsRequireSources ? "Use only supplied verified facts; invent no details or sources." : "Use the supplied topic context and search leads for a useful explanation or opinion. Do not invent citations, precise dates, numbers, or creator experiences."} Hook text must be concise and honest.`
    : "Follow the supplied template as data. Return every required section once and optional sections only when relevant. Hook/CTA marker sections can have empty narration; the application inserts configured copy. Place hooks by narrative progression, resolve every narrative question, do not invent creator experiences, and return only the requested JSON schema.";
  const generationSchema = z.toJSONSchema(responseSchema);
  const generationPrompt = JSON.stringify(prompt);
  const generationTokenLimit = config.providers.llm === "groq" ? Math.min(config.providers.maxOutputTokens, 2200) : config.providers.maxOutputTokens;
  const generationEstimate=estimateCloudRequestTokens({prompt:generationPrompt,systemInstruction:generationSystemInstruction,schema:generationSchema,maxOutputTokens:generationTokenLimit});
  const localContextLimit=config.providers.llm === "ollama" ? Math.min(config.providers.contextLimitTokens, Number(process.env.DVS_OLLAMA_CONTEXT_SIZE ?? 4096)) : undefined;
  const useSectionBatches=(config.providers.llm === "groq" && generationEstimate.totalTokens > 6400) ||
    (config.providers.llm === "ollama" && generationEstimate.totalTokens > (localContextLimit ?? 4096));
  const useEvidenceSectionBatches=useSectionBatches&&Boolean(research&&facts.length);
  if(useSectionBatches&&!useEvidenceSectionBatches&&researchRequirements.mode==="required")
    throw new Error("Reviewed research claims are required to plan this template safely.");
  if (config.providers.llm === "groq" && generationEstimate.totalTokens > 6400) {
    if (!research || !facts.length) throw new Error(`Template request is estimated at ${generationEstimate.totalTokens} tokens (${generationEstimate.inputTokens} input + ${generationEstimate.outputTokens} output), above the shared Groq 6400 TPM operating target; no request was sent.`);
  }
  let generationResponse: Awaited<ReturnType<Llm["generate"]>>;
  let generated: z.infer<typeof responseSchema>;
  if (useSectionBatches) {
    const expectedOpening=["opening-only","automatic","fixed-intermediate-count","section-based"].includes(template.hooks.policy) ||
      (template.hooks.policy==="custom"&&template.hooks.openingTypes.length>0);
    const expectedClosing=template.hooks.closingTypes.length>0||template.hooks.customHooks.some(({type})=>type==="closing-hook");
    const openingTypes=(template.hooks.openingTypes.length?template.hooks.openingTypes:["opening-hook"]) as [typeof hookTypes[number],...typeof hookTypes[number][]];
    const closingTypes=(template.hooks.closingTypes.length?template.hooks.closingTypes:["closing-hook"]) as [typeof hookTypes[number],...typeof hookTypes[number][]];
    const intermediateTypes=(template.hooks.intermediateTypes.length?template.hooks.intermediateTypes:["curiosity-gap"]) as [typeof hookTypes[number],...typeof hookTypes[number][]];
    const targetSeconds=config.scriptTemplate.targetDurationSeconds??config.duration;
    const targetSpeakingRate=config.scriptTemplate.speakingRateWpm??template.speakingRateWpm;
    // Match the requested narration duration at the configured speaking rate.
    // The prior 1.2 multiplier over-targeted scripts by 20% (for example,
    // 1,800 words for a 10-minute, 150-WPM documentary).
    const spokenTargetWords=Math.ceil(targetSeconds*targetSpeakingRate/60);
    const markerIds=new Set(["opening-hook","intermediate-hooks","closing-hook","opening-cta","closing-cta"]);
    const spokenSections=sections.filter(({id})=>!markerIds.has(id));
    const totalWeight=spokenSections.reduce((sum,{relativeDurationWeight})=>sum+relativeDurationWeight,0)||spokenSections.length;
    const targets=new Map(sections.map((section)=>{
      if(markerIds.has(section.id))return [section.id,0] as const;
      const raw=Math.round(spokenTargetWords*(section.relativeDurationWeight||1)/totalWeight);
      return [section.id,Math.max(section.minWords??0,Math.min(section.maxWords??raw,raw))] as const;
    }));
    const outlineSchema = z.strictObject({
      sectionFactPlans: z.array(z.strictObject({templateSectionId:identifier,factIds:z.array(identifier).max(100)})).length(sections.length),
      openingHook:expectedOpening?z.strictObject({type:z.enum(openingTypes),text:safeText.max(180),questionId:identifier.optional()})
        :z.strictObject({type:z.enum(openingTypes),text:safeText.max(180),questionId:identifier.optional()}).optional(),
      closingHook:expectedClosing?z.strictObject({type:z.enum(closingTypes),text:safeText.max(180),questionId:identifier.optional()})
        :z.strictObject({type:z.enum(closingTypes),text:safeText.max(180),questionId:identifier.optional()}).optional(),
      intermediateHooks:z.array(z.strictObject({type:z.enum(intermediateTypes),text:safeText.max(180),afterSectionId:identifier,questionId:identifier.optional()})).length(expectedIntermediate),
      narrativeQuestions:z.array(z.strictObject({id:identifier,question:safeText.max(180),openedInSectionId:identifier,
        resolvedInSectionId:identifier,resolutionSummary:safeText.max(180)})).max(10),
    });
    // Keep the planning request bounded for local 4K-context models. Full source
    // evidence stays in each section-writing request; this outline only assigns
    // already-reviewed fact IDs and plans retention devices.
    const outlinePrompt = JSON.stringify({task:`Plan a coherent documentary. Return exactly one plan row for every listed section, including marker and closing sections; use [] when no fact is appropriate. Assign verified fact IDs to each section and cover the relevant areas. Facts may recur only for accurate framing/recap. Include exactly ${expectedOpening?1:0} opening hook, ${expectedIntermediate} intermediate hooks and ${expectedClosing?1:0} closing hook when configured. Place hooks by narrative progression; questions only when later resolved. No invented facts. Return JSON.`,
      topic:config.topic,language,sections:sections.map(({id,name,required})=>[id,name,required]),
      hooks:[template.hooks.policy,template.hooks.intermediateCount,template.hooks.openingTypes,template.hooks.closingTypes],
      facts:facts.map(({id,heading})=>[id,heading[language].slice(0,55)]),
      coverage:(research?.coverageAreas??[]).map(({id,factIds:areaFactIds})=>[id,areaFactIds.filter((factId)=>facts.some(({id})=>id===factId))]),
      excluded:(research?.excludedClaims??[]).map(({fact})=>fact.id),
      conflicts:(research?.decisions??[]).map(({key,strategy,approvedClaimId,excludedFactIds})=>[key,strategy,approvedClaimId,excludedFactIds]),
      creatorInformation:creatorInformation.slice(0,1200),sourceScript:sourceScript?.slice(0,1200),
      instructions:[template.customInstructions,config.scriptTemplate.instructions].filter(Boolean).join(" ").slice(0,500)});
    const outlineSystem=language === "en"
      ? "Plan a coherent documentary narrative using only the supplied verified facts. Do not invent facts or present reconstructions as archival footage. Return JSON matching the schema."
      : language === "es" ? "Planifica una narración documental coherente utilizando solo los hechos verificados suministrados. No inventes hechos ni presentes reconstrucciones como material de archivo. Devuelve JSON según el esquema."
        : "Plane uma narrativa documental em sequência, usando só os fatos verificados fornecidos. Não invente fatos nem trate reconstruções como arquivo. Retorne JSON conforme o esquema.";
    const outlineSchemaJson=z.toJSONSchema(outlineSchema);
    const outlineOutputTokenLimit=config.providers.llm === "ollama"?Math.min(1600,Math.max(600,(localContextLimit??4096)-estimateCloudRequestTokens({
      prompt:outlinePrompt,systemInstruction:outlineSystem,schema:outlineSchemaJson,maxOutputTokens:0}).inputTokens-100)):900;
    const outlineEstimate=estimateCloudRequestTokens({prompt:outlinePrompt,systemInstruction:outlineSystem,schema:outlineSchemaJson,maxOutputTokens:outlineOutputTokenLimit});
    const outlineLimit=config.providers.llm === "groq" ? 6400 : localContextLimit ?? config.providers.contextLimitTokens;
    if(outlineEstimate.totalTokens>outlineLimit)throw new Error(`Narrative outline is estimated at ${outlineEstimate.totalTokens} tokens (${outlineEstimate.inputTokens} input + ${outlineOutputTokenLimit} output), above the configured ${config.providers.llm} request limit ${outlineLimit}; no request was sent.`);
    const outline = outlineSchema.parse((await llm.generate(outlinePrompt,signal,z.toJSONSchema(outlineSchema),{
      task:"narrativeStructure",maxOutputTokens:outlineOutputTokenLimit,systemInstruction:outlineSystem})).output);
    const trackedQuestionIds=new Set(outline.narrativeQuestions.map(({id})=>id));
    for(const hook of [outline.openingHook,outline.closingHook,...outline.intermediateHooks]){
      if(hook?.questionId&&!trackedQuestionIds.has(hook.questionId)){
        generationWarnings.push(`Removed dangling narrative-question reference '${hook.questionId}' from a hook; no matching tracked question was returned.`);
        delete hook.questionId;
      }
    }
    const plansBySection = new Map<string,{templateSectionId:string;factIds:string[]}[]>();
    for(const row of outline.sectionFactPlans)plansBySection.set(row.templateSectionId,[...(plansBySection.get(row.templateSectionId)??[]),row]);
    const missingSections=sections.filter(({id,required})=>required&&!plansBySection.has(id));
    if(missingSections.length){
      generationWarnings.push("Restored omitted template section plans: "+missingSections.map(({id})=>id).join(", "));
      for(const {id} of missingSections)outline.sectionFactPlans.push({templateSectionId:id,factIds:[]});
    }
    outline.sectionFactPlans=sections.flatMap(({id})=>outline.sectionFactPlans.filter(row=>row.templateSectionId===id).slice(0,1));
    const knownFacts=new Set(facts.map(({id})=>id));
    const unknownFacts=outline.sectionFactPlans.flatMap(({factIds})=>factIds.filter(id=>!knownFacts.has(id)));
    if(unknownFacts.length){
      generationWarnings.push(`Removed ${unknownFacts.length} unrecognized fact reference(s) from the outline. Only reviewed evidence can be assigned.`);
      for(const row of outline.sectionFactPlans)row.factIds=[...new Set(row.factIds.filter(id=>knownFacts.has(id)))];
    }
    const sectionPlans=outline.sectionFactPlans.map((plan,index)=>{
      const definition=sections.find(({id})=>id===plan.templateSectionId);
      if(definition?.position.last&&!plan.factIds.length){
        const recapFacts=[...new Set(outline.sectionFactPlans.slice(0,index).flatMap(({factIds:ids})=>ids))];
        const boundedRecap=config.providers.llm === "ollama"?recapFacts.slice(-5):recapFacts;
        return {...plan,factIds:boundedRecap};
      }
      return plan;
    });
    const generatedRows: z.infer<typeof responseSchema.shape.sections>[number][]=[];
    // Keep each factual section in its own bounded response. Groq models can
    // return HTTP 200 while truncating multi-section JSON at the output limit;
    // single-section responses remain resumable through the shared response cache.
    const sectionsPerRequest = 1;
    const plannedGroups=Array.from({length:Math.ceil(sectionPlans.length/sectionsPerRequest)},(_,index)=>
      sectionPlans.slice(index*sectionsPerRequest,(index+1)*sectionsPerRequest));
    const continuitySummaries:{sectionId:string;summary:string}[]=[];
    for(const group of plannedGroups){
      signal.throwIfAborted();
      const assignedSection=group[0]!;
      const groupFactIds=new Set(group.flatMap(({factIds:ids})=>ids));
      const groupFacts=facts.filter(({id})=>groupFactIds.has(id));
      const groupSourceIds=new Set(groupFacts.flatMap(({sourceIds})=>sourceIds));
      const assignedFactIds=assignedSection.factIds;
      const assignedFactIdSchema=assignedFactIds.length?z.enum(assignedFactIds as [string,...string[]]):z.string();
      const groupSchema=z.strictObject({sections:z.array(z.strictObject({templateSectionId:z.literal(assignedSection.templateSectionId),heading:safeText.max(120),
        narration:z.array(safeText.max(2000)).max(12).describe("Return a complete spoken paragraph for every non-marker section."),factIds:z.array(assignedFactIdSchema).length(assignedFactIds.length)})).length(1)});
      const groupTask=language === "en"
        ? "Write only the assigned sections in natural American English. Keep each section within 10% of its targetWordCount; if your draft is longer, condense it before returning. Develop the assigned facts through source-supported context, documented consequences, attributed perspectives, source limitations and clear transitions; use several concise paragraphs when the target calls for them. Use only assigned facts and directly supplied context; every factual sentence must be supported. Invent no scene, private thought, dialogue, sensory detail, setting, exact date, name, number or causal link. Do not claim what historians argue, what nations learned, what a conflict symbolizes, or what caused an event unless the supplied evidence states it. Never include fact IDs, JSON/schema directions, production instructions or this prompt in narration. Avoid repetition and filler. If assigned evidence cannot sustain the target, write less rather than speculate. Return exact assigned factIds. Hook/CTA markers may have empty narration."
        : language === "es" ? "Escribe solo las secciones asignadas, en orden y en español natural, con tono documental y ritmo coherentes. Procura alcanzar la cantidad aproximada de palabras habladas sin repetición ni relleno. Desarrolla los hechos asignados mediante contexto sustentado, causalidad demostrada, consecuencias humanas documentadas, incertidumbres de las fuentes y transiciones. Añade ningún detalle, fecha, número, persona, cita o fuente sin apoyo. Si la evidencia no sostiene la duración, no especules ni rellenes. Los marcadores CTA/gancho pueden tener narración vacía. Reutiliza exactamente los factIds asignados."
          : "Escreva apenas as seções deste lote, na ordem fornecida. Narração em português brasileiro, tom e ritmo consistentes. Mire o número aproximado de palavras faladas indicado para cada seção, sem repetir ideias nem usar preenchimento. Desenvolva os fatos atribuídos por meio de contexto sustentado, relações causais comprovadas, consequências humanas documentadas, incertezas das fontes e transições. Cada relação entre pessoas, unidades, instituições, datas e quantidades precisa estar explicitamente apoiada pelas evidências. Não acrescente detalhes, datas, números, pessoas ou fontes. A conclusão pode recapitular fatos anteriores usando os factIds de recap atribuídos. Se a evidência não sustentar a duração pedida, não especule nem invente para preencher. Marker sections de CTA/hook podem ter narration vazia. Reutilize os factIds exatos atribuídos a cada seção.";
      const groupPrompt=JSON.stringify({task:groupTask,
        topic:config.topic,language,audience:template.targetAudience||config.audience,narrationStyle:template.narrationStyle,tone:template.tone,
        targetDurationSeconds:targetSeconds,targetSpeakingRateWpm:targetSpeakingRate,
        sectionPlans:group.map((row)=>({section:(()=>{const section=sections.find(({id})=>id===row.templateSectionId)!;
          return {id:section.id,name:section.name,position:section.position,
            generationInstructions:section.generationInstructions.slice(0,160),transitionInstructions:section.transitionInstructions.slice(0,100),minWords:section.minWords,maxWords:section.maxWords};})(),factIds:row.factIds,
          targetWordCount:targets.get(row.templateSectionId)??0})),
        evidence:groupFacts.map(({id,heading,copy,sourceIds})=>({id,heading:heading[language],evidence:copy[language],sourceIds})),
        supportingContext:config.providers.llm === "ollama" ? [] : selectedContext.filter(({sourceIds})=>sourceIds.some((id)=>groupSourceIds.has(id)))
          .slice(0,3).map(({id,title,copy})=>({id,title:title.slice(0,100),context:copy[language].slice(0,220)})),
        creatorInformation,sourceScriptToRevise:sourceScript,
        approvedDisputedClaims:(research?.approvedDisputedClaims??[]).filter(({sourceIds})=>sourceIds.some((id)=>groupSourceIds.has(id))
          ).map(({id,heading,copy,sourceIds})=>({id,heading:heading[language],supportedApproximation:copy[language],sourceIds})),
        narrativeContinuity:continuitySummaries.slice(-2).map((entry)=>({...entry,instruction:"Editorial continuity aid only; not a source of factual evidence. Do not repeat it verbatim."})),
        customInstructions:[template.customInstructions,template.researchRequirements.instructions,config.scriptTemplate.instructions].filter(Boolean).join(" ").slice(0,1000)});
      const wordsForSection=targets.get(group[0]!.templateSectionId)??0;
      const outputTokensPerWord=config.providers.llm === "ollama"?8:4;
      const preferredGroupOutputLimit=Math.min(generationTokenLimit,Math.max(800,Math.ceil(wordsForSection*outputTokensPerWord)));
      const groupInputTokens=estimateCloudRequestTokens({prompt:groupPrompt,systemInstruction:generationSystemInstruction,schema:z.toJSONSchema(groupSchema),maxOutputTokens:0}).inputTokens;
      // Keep extra headroom below the locally reserved 80% of Groq's
      // advertised 8k TPM. Provider-side tokenization and rolling windows can
      // differ slightly from our estimator; a 400-token cushion avoids a
      // locally-approved request being rejected at the provider boundary.
      const groupAvailableOutput=config.providers.llm === "ollama" ? (localContextLimit ?? 4096)-groupInputTokens : 6000-groupInputTokens;
      const groupOutputTokenLimit=Math.min(preferredGroupOutputLimit,groupAvailableOutput);
      if(groupOutputTokenLimit<300)throw new Error(`Script section ${group[0]!.templateSectionId} requires ${groupInputTokens} input tokens; shorten supplied research context before generation.`);
      if(groupOutputTokenLimit<preferredGroupOutputLimit)generationWarnings.push(`Script section ${group[0]!.templateSectionId} output allowance was reduced from ${preferredGroupOutputLimit} to ${groupOutputTokenLimit} tokens to fit the configured ${config.providers.llm} context/request limit.`);
      let generatedGroup: z.infer<typeof groupSchema> | undefined;
      const markerIds=new Set(["opening-cta","closing-cta","opening-hook","intermediate-hooks"]);
      for(let attempt=0;attempt<3;attempt++){
        const requestPrompt=attempt===0?groupPrompt:JSON.stringify({...JSON.parse(groupPrompt),
          repairInstruction:"The previous response omitted narration. Return at least one complete spoken paragraph for this section. Use only supplied evidence or user context."});
        const candidate=groupSchema.parse((await llm.generate(requestPrompt,signal,z.toJSONSchema(groupSchema),{
          task:"scriptGeneration",temperature:config.providers.temperature,maxOutputTokens:groupOutputTokenLimit,
          systemInstruction:generationSystemInstruction})).output);
        if(candidate.sections.every(row=>row.narration.length>0||markerIds.has(row.templateSectionId))){
          generatedGroup=candidate;break;
        }
        generationWarnings.push(`Retried empty narration for section ${assignedSection.templateSectionId}.`);
      }
      if(!generatedGroup){
        // Reuse the exact reviewed evidence when a local model returns an empty
        // section. Never turn an invented identifier into a source.
        if(groupFacts.length){
          generatedGroup={sections:[{templateSectionId:assignedSection.templateSectionId,
            heading:sections.find(s=>s.id===assignedSection.templateSectionId)!.name,
            narration:groupFacts.map(f=>f.copy[language].slice(0,1800)).slice(0,12),factIds:assignedFactIds}]};
          generationWarnings.push(`Section ${assignedSection.templateSectionId} used reviewed source text after empty model responses.`);
        }else{
          const plain=await llm.generate(JSON.stringify({task:"Write one spoken paragraph only for this script section. Return narration text only. Do not invent personal experiences or factual claims.",
            topic:config.topic,language,section:sections.find(s=>s.id===assignedSection.templateSectionId)?.generationInstructions,
            creatorInformation,sourceScript}),signal,undefined,{task:"scriptGeneration",maxOutputTokens:groupOutputTokenLimit});
          const narration=typeof plain.output==="string"?plain.output.trim():"";
          if(!narration||productionMetaNarrationSentences([narration]).length)throw new Error(`Section ${assignedSection.templateSectionId} has no usable narration.`);
          generatedGroup={sections:[{templateSectionId:assignedSection.templateSectionId,
            heading:sections.find(s=>s.id===assignedSection.templateSectionId)!.name,narration:[narration.slice(0,1800)],factIds:[]}]};
          generationWarnings.push(`Section ${assignedSection.templateSectionId} used a plain-text recovery request.`);
        }
      }
      for(const row of generatedGroup.sections){
        const meta=productionMetaNarrationSentences(row.narration);
        if(meta.length)throw new Error(`Section '${row.templateSectionId}' contains production instructions or schema text in spoken narration: ${meta.slice(0,2).join(" | ")}`);
      }
      // Small local models often answer with a single sentence despite the
      // requested section length. Request a bounded continuation using the same
      // evidence, and retain only genuinely new spoken paragraphs.
      if(config.providers.llm==="ollama"&&!markerIds.has(assignedSection.templateSectionId)&&wordsForSection>=60){
        const row=generatedGroup.sections[0]!;
        for(let attempt=0;attempt<2&&wordCount(row.narration.join(" "))<wordsForSection*.75;attempt++){
          const continuation=await llm.generate(JSON.stringify({...JSON.parse(groupPrompt),
            task:"Continue this section with new spoken paragraphs. Develop the supplied evidence or user context in detail. Do not repeat existing text or invent facts. Return narration text only.",
            existingNarration:row.narration,remainingWords:Math.max(20,wordsForSection-wordCount(row.narration.join(" ")))}),
            signal,undefined,{task:"scriptGeneration",maxOutputTokens:groupOutputTokenLimit,systemInstruction:generationSystemInstruction});
          const text=typeof continuation.output==="string"?continuation.output.trim():"";
          if(!text||productionMetaNarrationSentences([text]).length)break;
          const normalized=(s:string)=>s.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
          const existing=normalized(row.narration.join(" "));
          const additions=text.split(/\n+/u).map(s=>s.trim()).filter(s=>s.length>0&&s.length<=1800&&!existing.includes(normalized(s)));
          if(!additions.length||row.narration.length+additions.length>12)break;
          row.narration.push(...additions);
        }
      }
      for(const row of generatedGroup.sections){
        const planned=group.find(({templateSectionId})=>templateSectionId===row.templateSectionId)?.factIds??[];
        if(row.factIds.length!==planned.length||row.factIds.some((id)=>!planned.includes(id)))
          throw new Error(`Script section '${row.templateSectionId}' changed its approved research fact assignment.`);
      }
      generatedRows.push(...generatedGroup.sections);
      for(const row of generatedGroup.sections){
        const summary=row.narration.join(" ").split(/(?<=[.!?])\s+/u).slice(-2).join(" ").slice(0,600);
        if(summary)continuitySummaries.push({sectionId:row.templateSectionId,summary});
      }
    }
    const merged = responseSchema.parse({sections:generatedRows,openingHook:outline.openingHook,closingHook:outline.closingHook,
      intermediateHooks:outline.intermediateHooks,narrativeQuestions:outline.narrativeQuestions});
    generated = merged;
    const generationUsage={strategy:config.providers.llm === "groq" ? "quota-aware-section-batches" : "context-aware-section-batches",sections:plannedGroups.length};
    generationResponse={output:merged,usage:generationUsage};
  } else {
    generationResponse = await llm.generate(generationPrompt, signal, generationSchema, {
      task: "scriptGeneration", temperature: config.providers.temperature, maxOutputTokens: generationTokenLimit,
      systemInstruction: generationSystemInstruction});
    generated = responseSchema.parse(generationResponse.output);
  }
  const closingHookConfigured=template.hooks.closingTypes.length>0||template.hooks.customHooks.some(({type})=>type==="closing-hook");
  if(generated.closingHook&&!closingHookConfigured){
    delete generated.closingHook;
    generationWarnings.push("The model returned a closing hook, but the selected template does not configure one; it was omitted.");
  }
  const generatedSectionPositions=new Map(generated.sections.map(({templateSectionId},index)=>[templateSectionId,index]));
  const unresolvedQuestions=generated.narrativeQuestions.filter(({openedInSectionId,resolvedInSectionId,resolutionSummary})=>{
    const opened=generatedSectionPositions.get(openedInSectionId),resolved=generatedSectionPositions.get(resolvedInSectionId);
    return opened===undefined||resolved===undefined||resolved<=opened||!resolutionSummary.trim();
  });
  if(unresolvedQuestions.length){
    const unresolvedIds=new Set(unresolvedQuestions.map(({id})=>id));
    const linkedHooks=[generated.openingHook,generated.closingHook,...generated.intermediateHooks]
      .filter((hook):hook is GeneratedHook=>Boolean(hook?.questionId&&unresolvedIds.has(hook.questionId)));
    if(linkedHooks.length)throw new Error("Narrative hooks link to questions that are not resolved in later sections: "+
      [...new Set(linkedHooks.map(({questionId})=>questionId))].join(", "));
    generated={...generated,narrativeQuestions:generated.narrativeQuestions.filter(({id})=>!unresolvedIds.has(id))};
    generationWarnings.push(`Omitted ${unresolvedQuestions.length} narrative question(s) because the outline did not resolve them in a later section: ${[...unresolvedIds].join(", ")}.`);
  }
  const byId = new Map(sections.map((item) => [item.id, item]));
  const generatedCounts = new Map<string, number>();
  for (const row of generated.sections) {
    const target = byId.get(row.templateSectionId)!;
    const count = (generatedCounts.get(row.templateSectionId) ?? 0) + 1;
    generatedCounts.set(row.templateSectionId, count);
    if (!target.repeatable && count > 1) throw new Error(`Non-repeatable template section was repeated: ${target.id}`);
    const words = wordCount(row.narration.join(" "));
    if ((target.minWords !== undefined && words < target.minWords) || (target.maxWords !== undefined && words > target.maxWords)) {
      throw new Error(`Template section '${target.name}' has ${words} words outside its configured bounds.`);
    }
    const unknownFacts = row.factIds.filter((id) => !facts.some(({id: known}) => known === id));
    if (unknownFacts.length) throw new Error(`Template generation used unverified fact IDs: ${[...new Set(unknownFacts)].join(", ")}`);
    const emptyMarker = ["opening-cta", "closing-cta", "opening-hook", "intermediate-hooks"].includes(target.id);
    if (!row.narration.length && !emptyMarker) throw new Error(`Template section '${target.name}' has no narration.`);
    // A section may contain a non-factual hook or transition without a fact ID.
    // The evidence-only validation pass below decides whether any factual claims
    // in that section lack support; do not reject by section shape alone.
  }
  const absentRequired = sections.filter(({id, required}) => required && !generatedCounts.has(id));
  if (absentRequired.length) throw new Error("Template omitted required sections: " + absentRequired.map(({id}) => id).join(", "));
  for (const [id, count] of generatedCounts) if (count > 1 && !byId.get(id)?.repeatable) throw new Error(`Section ${id} is not repeatable.`);
  for (const definition of sections) {
    const count = generatedCounts.get(definition.id) ?? 0;
    if (count < definition.minRepetitions || (definition.maxRepetitions !== undefined && count > definition.maxRepetitions)) {
      throw new Error(`Template section '${definition.name}' repetition count ${count} is outside ${definition.minRepetitions}..${definition.maxRepetitions ?? "unbounded"}.`);
    }
  }
  const seenHookTexts=new Set<string>();
  generated.intermediateHooks=generated.intermediateHooks.map((hook,index)=>{
    const key=hook.text.trim().normalize("NFD").toLocaleLowerCase();
    if(seenHookTexts.has(key)||key===generated.openingHook?.text.trim().normalize("NFD").toLocaleLowerCase()||
      key===generated.closingHook?.text.trim().normalize("NFD").toLocaleLowerCase()){
      const alternatives=language==="pt"?["Que contexto ajuda a entender essa passagem?","Como essa perspectiva muda a leitura do que veio antes?","Que questões permanecem em aberto?","Quais limites aparecem nas fontes?"]:
        language==="es"?["¿Qué contexto ayuda a entender este pasaje?","¿Cómo cambia esta perspectiva la lectura anterior?","¿Qué preguntas siguen abiertas?","¿Qué límites presentan las fuentes?"]:
          ["What context helps explain this passage?","How does this perspective change the earlier account?","Which questions remain open?","What limits do the sources reveal?"];
      const text=alternatives[index%alternatives.length]!;
      generationWarnings.push("Replaced a repeated intermediate hook with a distinct question.");return {...hook,text,questionId:undefined};
    }
    seenHookTexts.add(key);return hook;
  });
  const retention = retentionPlan(template, generated.sections, generated.openingHook, generated.intermediateHooks, generated.closingHook, generated.narrativeQuestions);
  const allowedOpeningTypes = [...template.hooks.openingTypes, ...template.hooks.customHooks.filter(({type}) => type === "opening-hook").map(({type}) => type)];
  const allowedClosingTypes = [...template.hooks.closingTypes, ...template.hooks.customHooks.filter(({type}) => type === "closing-hook").map(({type}) => type)];
  if (retention.opening && !allowedOpeningTypes.includes(retention.opening.type)) {
    throw new Error(`Opening hook type '${retention.opening.type}' is not allowed by this template.`);
  }
  if (retention.closing && !allowedClosingTypes.includes(retention.closing.type)) {
    throw new Error(`Closing hook type '${retention.closing.type}' is not allowed by this template.`);
  }
  if (retention.intermediate.some(({type}) => !template.hooks.intermediateTypes.includes(type))) {
    throw new Error("A generated intermediate hook type is not allowed by this template.");
  }
  const generatedSectionIds = new Set(generated.sections.map(({templateSectionId}) => templateSectionId));
  if (template.hooks.policy === "section-based") for (const item of sections.filter(({id, hookTypes: types}) =>
    types.some((type) => type !== "opening-hook" && type !== "closing-hook") && generatedSectionIds.has(id))) {
    if (!generated.intermediateHooks.some(({afterSectionId, type}) => afterSectionId === item.id && item.hookTypes.includes(type))) {
      throw new Error(`Section '${item.id}' requires a configured section-based hook.`);
    }
  }
  if (template.hooks.policy === "custom") for (const hook of template.hooks.customHooks.filter(({type}) => type !== "opening-hook" && type !== "closing-hook")) {
    if (!generated.intermediateHooks.some((row) => row.type === hook.type && (!hook.afterSectionId || row.afterSectionId === hook.afterSectionId))) {
      throw new Error(`Custom hook requirement was omitted: ${hook.type}${hook.afterSectionId ? ` after ${hook.afterSectionId}` : ""}`);
    }
  }
  const openingHooks = retention.opening ? [retention.opening.text] : [];
  const hooksAfter = new Map<string, string[]>();
  for (const hook of retention.intermediate) hooksAfter.set(hook.afterSectionId!, [...(hooksAfter.get(hook.afterSectionId!) ?? []), hook.text]);
  const spokenCtas: StructuredTemplateScript["cta"]["spoken"] = [];
  const sectionOrder = generated.sections.map(({templateSectionId}) => templateSectionId);
  const ctaTextFor = (placement: "opening" | "intermediate" | "closing") => [placement === "opening" ? template.cta.openingText
    : placement === "intermediate" ? template.cta.intermediateText : template.cta.closingText,
    template.cta.requestSubscription ? languageLine(language, "subscribe") : "",
    template.cta.requestLikeAndShare ? languageLine(language, "like-share") : "", template.cta.commentQuestion || "",
    template.cta.customPromotionalText].filter(Boolean);
  const addCta = (placement: "opening" | "intermediate" | "closing", sectionId?: string) => {
    if (!template.cta[placement]) return;
    for (const text of ctaTextFor(placement)) spokenCtas.push({placement, text, ...(sectionId ? {sectionId} : {})});
  };
  const openingCtaSection = sectionOrder.includes("opening-cta") ? "opening-cta" : sectionOrder[0];
  const closingCtaSection = sectionOrder.includes("closing-cta") ? "closing-cta" : sectionOrder.at(-1);
  addCta("opening", openingCtaSection);
  if (template.cta.intermediate) {
    const targets = template.cta.intermediateAfterSectionIds.length ? template.cta.intermediateAfterSectionIds
      : [sectionOrder[Math.max(0, Math.floor(sectionOrder.length / 2) - 1)]!];
    for (const id of targets) for (const text of ctaTextFor("intermediate")) spokenCtas.push({placement: "intermediate", text, sectionId: id});
  }
  addCta("closing", closingCtaSection);
  const generatedMap = new Map<string, GeneratedSection[]>();
  generated.sections.forEach((row) => generatedMap.set(row.templateSectionId, [...(generatedMap.get(row.templateSectionId) ?? []), row]));
  const sectionMetadata: StructuredTemplateScript["sections"] = [];
  const scriptSections: ScriptSection[] = [];
  const factsById = new Map(facts.map((fact) => [fact.id, fact]));
  let position = 0;
  for (const [templateSectionId, rows] of generatedMap) for (const row of rows) {
    const id = rows.length > 1 ? `${templateSectionId}-${position + 1}` : templateSectionId;
    const narration = [...(position === 0 ? openingHooks : []), ...row.narration];
    for (const hook of hooksAfter.get(templateSectionId) ?? []) narration.push(hook);
    if (position === generated.sections.length - 1 && retention.closing) narration.push(retention.closing.text);
    for (const cta of spokenCtas.filter((item) => item.sectionId === templateSectionId)) narration.push(cta.text);
    const sourceIds = [...new Set(row.factIds.flatMap((factId) => factsById.get(factId)?.sourceIds ?? []))];
    const motif = factsById.get(row.factIds[0] ?? "")?.motif ?? "record";
    scriptSections.push({id, heading: row.heading, paragraphs: narration, facts: row.factIds, sourceIds, motif});
    sectionMetadata.push({id, heading: row.heading, narration, spokenText: narration.join(" ").trim(), factIds: row.factIds,
      sourceIds, hookAnnotations: [...(position === 0 && retention.opening ? [retention.opening.type] : []),
        ...retention.intermediate.filter(({afterSectionId}) => afterSectionId === templateSectionId).map(({type}) => type),
        ...(position === generated.sections.length - 1 && retention.closing ? [retention.closing.type] : [])]});
    position++;
  }
  const warnings = [...generationWarnings, ...(research?.warnings ?? []), ...(allFacts.length > facts.length
    ? [`The script considered ${facts.length} of ${allFacts.length} preserved verified research claims, selected across narrative motifs; unused research remains in the project.`] : []), ...(!creatorInformation.trim() && template.sections.some(({id}) => id === "personal-experiences")
    ? ["Personal experience sections require user-supplied creator information; no biography or anecdote was generated."] : []),
    ...(!researchRequirements.factualClaimsRequireSources && (research?.candidates.length ?? 0) > 0
      ? ["Web search candidates informed topic context but remain unverified; review specific claims before publication."] : []),
    ...(researchRequirements.mode !== "required" && !research ? ["No independent research was attached; review current or precise claims before publication."] : [])];
  const cleanNarration = sectionMetadata.map(({spokenText}) => spokenText).join("\n\n");
  const structured: StructuredTemplateScript = {template, hooks: retention, narrativeQuestions: generated.narrativeQuestions,
    cta: {spoken: spokenCtas, links: template.cta.links}, sections: sectionMetadata, cleanNarration,
    factualReview: {researchUsed: Boolean(research), warnings}};
  const requestedDuration=config.scriptTemplate.targetDurationSeconds??config.duration;
  const estimatedSeconds = Math.round(wordCount(cleanNarration) / (config.scriptTemplate.speakingRateWpm ?? template.speakingRateWpm) * 60);
  const draft: Draft = {topic: config.topic, language, audience: template.targetAudience || config.audience, style: template.narrationStyle,
    sections: scriptSections, origin: "generated", usage: undefined,
    research: {warnings, decisions: research?.decisions ?? [], approvedDisputedClaims: research?.approvedDisputedClaims ?? []},
    durationAssessment: {targetSeconds: requestedDuration,
      estimatedSeconds, recommendShorterVideo: estimatedSeconds < requestedDuration * .75,
      ...(estimatedSeconds < requestedDuration * .75
        ? {recommendation: "The script is shorter than the selected template target. Expand only with supported research or user material; otherwise reduce the target duration."} : {})}};
  let validationUsage: unknown;
  if (research && researchRequirements.factualClaimsRequireSources) {
    const validationSchema = z.strictObject({unsupportedSectionIds: z.array(identifier)});
    const localValidationSchema=z.strictObject({supportedFactIds:z.array(identifier).max(100),
      unsupportedClaims:z.array(z.strictObject({sectionId:identifier,claim:safeText.max(300),reason:safeText.max(300)})).max(4)});
    const isExplicitlySupported=(reason:string,claim?:string)=>{
      const direct=/\b(?:supported by (?:evidence|f\d+|(?:verified\s+)?fact\s+f\d+)|evidence supports|supported in the evidence|fact\s+f\d+.{0,40}\bsupports? this claim|contains identical text|this claim is fully supported)\b/iu.test(reason)&&
        !/\b(?:not|isn't|is not|unsupported)\b.{0,24}\b(?:supported|evidence)\b/iu.test(reason);
      return direct||validatorReasonIsStyleOnly(reason)||Boolean(claim&&validatorReasonRepeatsSupportingEvidence(claim,reason));
    };
    const safeGeneratedHookTexts=new Set([
      "What do the sources establish, and where do historical interpretations diverge?",
      "What remains unresolved in the documented record?",
      "Which verified detail changes how this part of the story is understood?",
    ]);
    const quoteIsActionable=(section:{narration:string[]},claim:string)=>
      !safeGeneratedHookTexts.has(claim.trim())&&removeUnsupportedSentences(section.narration,[claim]).matchedClaims.includes(claim);
    const validationSystemInstruction=config.providers.llm === "ollama"
      ? "Audit only against supplied evidence. Flag unsupported dates, numbers, identities, affiliations, causal claims, or excluded disputes. Do not use outside knowledge. Return schema JSON only."
      : "Use only the supplied evidence. Flag claims unsupported by it, including excluded disputed values. Audit each factual dimension independently: dates, quantities, identities, affiliations, unit membership, command relationships and causal claims must each be explicit in evidence. Do not infer membership or command from shared nationality or theater. Never validate from general knowledge. Return JSON only.";
    let unsupported: string[]=[];const unsupportedDetails:{sectionId:string;claim:string;reason:string}[]=[];
    const validatedFactIdsBySection=new Map<string,Set<string>>();
    if(config.providers.llm==="groq"||config.providers.llm==="ollama"){
      const rows=structured.sections;
      const validationBatchSize=config.providers.llm==="ollama"?1:4;
      const validationBatches=Array.from({length:Math.ceil(rows.length/validationBatchSize)},(_,index)=>rows.slice(index*validationBatchSize,(index+1)*validationBatchSize));
      const usage:unknown[]=[];
      for(const batch of validationBatches){
        const usedFactIds=new Set(batch.flatMap(({factIds})=>factIds));
        const evidence=batch.flatMap(({factIds})=>factIds).map((factId)=>factsById.get(factId)).filter((fact)=>Boolean(fact));
        const usedSources=new Set(evidence.flatMap((fact)=>fact?.sourceIds??[]));
        const prompt=JSON.stringify({task:config.providers.llm === "ollama"
          ?"Audit only concrete, falsifiable historical claims in these sections against the complete verifiedFacts registry. Return supportedFactIds containing only IDs that support factual statements in the section. For an unsupported claim, quote a complete verbatim sentence from that section's narration (never a heading, paraphrase, fragment or isolated word) and give a short reason. Do not flag transitions, editorial directions, open questions, nonfactual hooks, cautious interpretation, or any claim supported by a verified fact, even if it was not in the section's initial assignment."
          :"Audit only these script sections. Flag factual claims unsupported by cited evidence or excluded by research decisions. Hooks that only introduce a topic or ask an open question are not factual claims.",
          sections:batch.map(({id,narration,factIds,sourceIds})=>({id,narration,citedFactIds:factIds,sourceIds,
            ...(config.providers.llm === "groq"?{evidence:factIds.map((factId)=>factsById.get(factId)?.copy[language])}:{})})),
          ...(config.providers.llm === "ollama"?{verifiedFacts:facts.map(({id,copy})=>({id,evidence:copy[language]}))}:{}),
          ...(config.providers.llm === "groq"?{sourceReferences:relevantSources.filter(({id})=>usedSources.has(id)),
            supportingContext:selectedContext.filter(({sourceIds})=>sourceIds.some((id)=>usedSources.has(id))).map(({id,title,copy,sourceIds})=>({id,title,context:copy[language],sourceIds}))}:{}),
          excludedClaims:research.excludedClaims.map(({fact,reason,conflictKey})=>({id:fact.id,value:fact.value,reason,conflictKey})),
          decisions:config.providers.llm === "groq"?research.decisions.map(({key,strategy,rationale,approvedClaimId,excludedFactIds})=>({key,strategy,rationale,approvedClaimId,excludedFactIds})):undefined,
          allowedFactIds:[...usedFactIds]});
        const result=await llm.generate(prompt,signal,z.toJSONSchema(config.providers.llm === "ollama"?localValidationSchema:validationSchema),{task:"scriptValidation",maxOutputTokens:config.providers.llm === "ollama"?1024:384,
          systemInstruction:validationSystemInstruction});
        const parsedLocal=config.providers.llm === "ollama"?localValidationSchema.parse(result.output):undefined;
        const localIssues=parsedLocal?.unsupportedClaims.filter((issue)=>!isExplicitlySupported(issue.reason,issue.claim)&&
          batch.some((row)=>row.id===issue.sectionId&&quoteIsActionable(row,issue.claim)))??[];
        if(parsedLocal&&localIssues.length!==parsedLocal.unsupportedClaims.length)
          generationWarnings.push(`Ignored ${parsedLocal.unsupportedClaims.length-localIssues.length} local validator item(s) that were self-contradictory or did not quote an actionable verbatim claim from narration.`);
        const invalid=config.providers.llm === "ollama"
          ?localIssues.map(({sectionId})=>sectionId)
          :validationSchema.parse(result.output).unsupportedSectionIds;
        if(invalid.some((id)=>!batch.some((row)=>row.id===id)))throw new Error("Script validator returned an unknown section ID.");
        if(config.providers.llm === "ollama")unsupportedDetails.push(...localIssues);
        if(parsedLocal){
          const knownIds=new Set(facts.map(({id})=>id));
          if(parsedLocal.supportedFactIds.some((id)=>!knownIds.has(id)))throw new Error("Local script validator returned an unknown verified fact ID.");
          for(const row of batch){
            const supported=new Set(parsedLocal.supportedFactIds);
            for(const id of row.factIds)if(supported.has(id))supported.add(id);
            validatedFactIdsBySection.set(row.id,supported);
          }
        }
        unsupported.push(...invalid);usage.push(result.usage);
      }
      validationUsage=usage;
    }else{
      const result = await llm.generate(JSON.stringify({task: "Audit this generated script. Flag section IDs containing factual claims unsupported by their provided evidence. Ignore hook wording that only introduces a topic or asks an open question.",
        sections: structured.sections.map(({id, narration, factIds, sourceIds}) => ({id, narration, evidence: factIds.map((factId) => factsById.get(factId)?.copy[language]), sourceIds})),
        supportingContext: research.supportingContext.map(({copy}) => copy[language]), excludedClaims: research.excludedClaims.map(({fact}) => fact.value),
        sourceReferences: research.sources, warnings: research.warnings, decisions: research.decisions}), signal, z.toJSONSchema(validationSchema),
      {task: "scriptValidation", maxOutputTokens: 768, systemInstruction: validationSystemInstruction});
      unsupported=validationSchema.parse(result.output).unsupportedSectionIds;validationUsage=result.usage;
    }
    if (unsupported.length && llm.provider !== "gemini") {
      const affectedIds=[...new Set(unsupported)];
      const affected=structured.sections.filter(({id})=>affectedIds.includes(id));
      const revisionSchema=z.strictObject({sections:z.array(z.strictObject({id:z.enum(affectedIds as [string,...string[]]),
        narration:z.array(safeText.max(2000)).max(12)})).length(affected.length)});
      const immutableFor=(sectionId:string)=>{
        const index=structured.sections.findIndex(({id})=>id===sectionId);
        return {opening:index===0?retention.opening?.text:undefined,
          intermediate:retention.intermediate.filter(({afterSectionId})=>afterSectionId===sectionId).map(({text})=>text),
          closing:index===structured.sections.length-1?retention.closing?.text:undefined,
          ctas:spokenCtas.filter(({sectionId:id})=>id===sectionId).map(({text})=>text)};
      };
      const makeRevisionRow=({id,heading,narration,factIds}:typeof affected[number])=>{
          const immutable=immutableFor(id);const protectedText=new Set([immutable.opening,immutable.closing,...immutable.intermediate,...immutable.ctas].filter((value):value is string=>Boolean(value)));
          const editable=narration.filter((line)=>!protectedText.has(line));
          const factsForSection=factIds.flatMap((factId)=>{const fact=factsById.get(factId);return fact?[{id:fact.id,heading:fact.heading[language],evidence:fact.copy[language],sourceIds:fact.sourceIds}]:[];});
          const sourceIdsUsed=new Set(factsForSection.flatMap(({sourceIds})=>sourceIds));
          return {id,heading,narration:editable,facts:factsForSection,
            ...(config.providers.llm === "ollama"?{unsupportedClaims:unsupportedDetails.filter((issue)=>issue.sectionId===id)}:{}),
            supportingContext:config.providers.llm === "ollama"?[]:research.supportingContext.filter(({sourceIds})=>sourceIds.some((sourceId)=>sourceIdsUsed.has(sourceId))).map(({title,copy})=>({title,context:copy[language]})),
            approvedDisputedClaims:(research.approvedDisputedClaims??[]).filter(({sourceIds})=>sourceIds.some((sourceId)=>sourceIdsUsed.has(sourceId))).map(({id:claimId,copy})=>({id:claimId,approvedApproximation:copy[language]})),
            immutableDirections:{opening:immutable.opening,intermediate:immutable.intermediate,closing:immutable.closing,ctas:immutable.ctas}};
        };
      const revisionRows: z.infer<typeof revisionSchema>["sections"][number][]=[];
      const revisionUsages:unknown[]=[];
      const revisionBatches=config.providers.llm === "ollama"?affected.map((section)=>[section]):[affected];
      for(const batch of revisionBatches){
        const ids=batch.map(({id})=>id) as [string,...string[]];
        const batchSchema=config.providers.llm === "ollama"
          ?z.strictObject({sections:z.array(z.strictObject({id:z.enum(ids),narration:z.array(safeText.max(2000)).max(12)})).length(batch.length)})
          :revisionSchema;
        const rows=batch.map(makeRevisionRow);
        const revisionPrompt=JSON.stringify({task:"Revise only these identified sections. Remove or accurately narrow every item in unsupportedClaims using its reason. Prefer deleting an unsupported sentence over replacing it with new material. Preserve other supported sentences and immutable hook/CTA wording. Add no fact, date, number, name, cause, scene, thought, quotation, source or URL absent from the supplied evidence. Do not pad to the target duration. Return one narration array per section.",
          sections:rows,...(config.providers.llm === "groq"?{excludedClaims:research.excludedClaims.map(({fact,reason})=>({id:fact.id,reason})),
            conflictDecisions:research.decisions.map(({key,strategy,rationale,approvedClaimId,excludedFactIds})=>({key,strategy,rationale,approvedClaimId,excludedFactIds}))}:{})});
        const revisionSystem="Edit only listed sections. Use attached verified evidence and preserve immutable hook/CTA text exactly. Return schema JSON only.";
        const inputTokens=config.providers.llm === "ollama"?estimateCloudRequestTokens({prompt:revisionPrompt,systemInstruction:revisionSystem,
          schema:z.toJSONSchema(batchSchema),maxOutputTokens:0}).inputTokens:0;
        const available=config.providers.llm === "ollama"?(localContextLimit??config.providers.contextLimitTokens)-inputTokens:1200;
        const targetOutput=Math.min(1200,Math.max(400,rows.reduce((sum,row)=>sum+wordCount(row.narration.join(" "))*2,160)));
        const outputLimit=Math.min(targetOutput,available);
        if(outputLimit<300)throw new Error(`Script revision for ${ids.join(", ")} requires ${inputTokens} input tokens; shorten its section or reviewed evidence.`);
        const response=await llm.generate(revisionPrompt,signal,z.toJSONSchema(batchSchema),{
          task:"scriptRevision",maxOutputTokens:outputLimit,systemInstruction:revisionSystem});
        revisionRows.push(...batchSchema.parse(response.output).sections);revisionUsages.push(response.usage);
      }
      const revision=revisionSchema.parse({sections:revisionRows});
      const revisions=new Map(revision.sections.map(({id,narration})=>[id,narration]));
      if(revisions.size!==affected.length)throw new Error("Selective script revision did not return each affected section exactly once.");
      for(const section of affected){
        const revised=revisions.get(section.id);if(!revised)throw new Error("Selective script revision omitted section "+section.id);
        const immutable=immutableFor(section.id);const index=structured.sections.findIndex(({id})=>id===section.id);
        const narration=[...(index===0&&immutable.opening?[immutable.opening]:[]),...revised,...immutable.intermediate,
          ...(index===structured.sections.length-1&&immutable.closing?[immutable.closing]:[]),...immutable.ctas];
        section.narration=narration;section.spokenText=narration.join(" ").trim();
        const draftSection=draft.sections.find(({id})=>id===section.id);if(draftSection)draftSection.paragraphs=narration;
      }
      structured.cleanNarration=structured.sections.map(({spokenText})=>spokenText).join("\n\n");
      const recheckSchema=z.strictObject({unsupportedSectionIds:z.array(z.enum(affectedIds as [string,...string[]]))});
      let remaining:string[]=[];let remainingDetails:{sectionId:string;claim:string;reason:string}[]=[];const recheckUsages:unknown[]=[];
      if(config.providers.llm === "ollama"){
        for(const section of affected){
          const sectionSchema=z.strictObject({supportedFactIds:z.array(identifier).max(100),
            unsupportedClaims:z.array(z.strictObject({sectionId:z.literal(section.id),claim:safeText.max(300),reason:safeText.max(300)})).max(4)});
          const prompt=JSON.stringify({task:"Check this revised section only against its cited evidence. Return each concrete factual claim unsupported by evidence or repeating an excluded disputed value, with a short reason. Do not flag style, cautious interpretation, or claims that the evidence supports. Return an empty unsupportedClaims array when all facts are supported.",
            section:{id:section.id,narration:section.narration,citedFactIds:section.factIds},verifiedFacts:facts.map(({id,copy})=>({id,evidence:copy[language]})),
            excludedClaims:research.excludedClaims.map(({fact})=>fact.value)});
          const response=await llm.generate(prompt,signal,z.toJSONSchema(sectionSchema),{task:"scriptValidation",maxOutputTokens:1024,systemInstruction:validationSystemInstruction});
          const checked=sectionSchema.parse(response.output);const reported=checked.unsupportedClaims;const issues=reported.filter((issue)=>!isExplicitlySupported(issue.reason,issue.claim)&&quoteIsActionable(section,issue.claim));
          if(issues.length!==reported.length)generationWarnings.push(`Ignored ${reported.length-issues.length} self-contradictory local recheck item(s) that explicitly said the claim was supported.`);
          const knownIds=new Set(facts.map(({id})=>id));if(checked.supportedFactIds.some((id)=>!knownIds.has(id)))throw new Error("Local script recheck returned an unknown verified fact ID.");
          validatedFactIdsBySection.set(section.id,new Set([...section.factIds,...checked.supportedFactIds]));
          remainingDetails.push(...issues);remaining.push(...issues.map(({sectionId})=>sectionId));recheckUsages.push(response.usage);
        }
      }else{
        const recheck=await llm.generate(JSON.stringify({task:"Audit only the revised sections for factual details unsupported by their cited evidence. Return unsupportedSectionIds only; an empty array means all revised sections are supported.",
          sections:affected.map(({id,narration,factIds,sourceIds})=>({id,narration,evidence:factIds.map((factId)=>factsById.get(factId)?.copy[language]),sourceIds})),
          supportingContext:research.supportingContext.map(({copy})=>copy[language]),excludedClaims:research.excludedClaims.map(({fact})=>fact.value),decisions:research.decisions}),
          signal,z.toJSONSchema(recheckSchema),{task:"scriptValidation",maxOutputTokens:384,systemInstruction:validationSystemInstruction});
        remaining=recheckSchema.parse(recheck.output).unsupportedSectionIds;recheckUsages.push(recheck.usage);
      }
      validationUsage=[...(Array.isArray(validationUsage)?validationUsage:[validationUsage]),...revisionUsages,...recheckUsages];
      structured.factualReview.warnings.push(`Selective revision and evidence recheck completed for ${affected.map(({id})=>id).join(", ")}.`);
      const cleanupUsages:unknown[]=[];let cleanupRemoved=0;
      for(let cleanupPass=0;remaining.length&&config.providers.llm === "ollama"&&cleanupPass<3;cleanupPass++){
        let removedCount=0;
        for(const section of affected){
          const issues=remainingDetails.filter(({sectionId})=>sectionId===section.id);if(!issues.length)continue;
          const immutable=immutableFor(section.id);const protectedText=new Set([immutable.opening,immutable.closing,...immutable.intermediate,...immutable.ctas].filter((value):value is string=>Boolean(value)));
          const claims=[...new Set(issues.map(({claim})=>claim))];
          const cleaned=removeUnsupportedSentences(section.narration,claims,protectedText);
          if(cleaned.matchedClaims.length!==claims.length)throw new Error(`Could not safely match every unsupported claim to an exact sentence in ${section.id}; details: ${JSON.stringify(issues)}`);
          if(cleaned.protectedClaims.length){
            const replacedHooks=new Map<string,string>();
            for(const {sentence} of cleaned.protectedMatches){
              let fallbackHook:string;
              const previouslyReplaced=[...replacedHooks].find(([original])=>textContainsNarrationSentence(original,sentence));
              if(previouslyReplaced)fallbackHook=previouslyReplaced[1];
              else if(retention.opening&&textContainsNarrationSentence(retention.opening.text,sentence)){fallbackHook="What do the sources establish, and where do historical interpretations diverge?";replacedHooks.set(retention.opening.text,fallbackHook);retention.opening.text=fallbackHook;}
              else if(retention.closing&&textContainsNarrationSentence(retention.closing.text,sentence)){fallbackHook="What remains unresolved in the documented record?";replacedHooks.set(retention.closing.text,fallbackHook);retention.closing.text=fallbackHook;}
              else {
                const intermediate=retention.intermediate.find(({text})=>textContainsNarrationSentence(text,sentence));
                if(intermediate){fallbackHook="Which verified detail changes how this part of the story is understood?";replacedHooks.set(intermediate.text,fallbackHook);intermediate.text=fallbackHook;}
                else throw new Error(`An unsupported immutable user annotation cannot be safely replaced in ${section.id}: ${sentence}`);
              }
              cleaned.narration=cleaned.narration.map((line)=>line===sentence?fallbackHook:line);
            }
            const hookWarning=`Replaced an unsupported model-generated hook in ${section.id} with a question grounded in the documented research.`;
            generationWarnings.push(hookWarning);warnings.push(hookWarning);structured.factualReview.warnings.push(hookWarning);
          }
          section.narration=cleaned.narration;section.spokenText=cleaned.narration.join(" ").trim();removedCount+=cleaned.removed.length;
          const draftSection=draft.sections.find(({id})=>id===section.id);if(draftSection)draftSection.paragraphs=cleaned.narration;
        }
        if(!removedCount)break;
        cleanupRemoved+=removedCount;structured.cleanNarration=structured.sections.map(({spokenText})=>spokenText).join("\n\n");
        remaining=[];remainingDetails=[];
        for(const section of affected){
          const sectionSchema=z.strictObject({supportedFactIds:z.array(identifier).max(100),
            unsupportedClaims:z.array(z.strictObject({sectionId:z.literal(section.id),claim:safeText.max(300),reason:safeText.max(300)})).max(4)});
          const prompt=JSON.stringify({task:"Recheck this revised section against the complete verifiedFacts registry. Return only concrete unsupported factual claims. Do not flag supported claims or style.",
            section:{id:section.id,narration:section.narration,citedFactIds:section.factIds},verifiedFacts:facts.map(({id,copy})=>({id,evidence:copy[language]})),
            excludedClaims:research.excludedClaims.map(({fact})=>fact.value)});
          const response=await llm.generate(prompt,signal,z.toJSONSchema(sectionSchema),{task:"scriptValidation",maxOutputTokens:1024,systemInstruction:validationSystemInstruction});
          const checked=sectionSchema.parse(response.output);const issues=checked.unsupportedClaims.filter((issue)=>!isExplicitlySupported(issue.reason,issue.claim)&&quoteIsActionable(section,issue.claim));
          remainingDetails.push(...issues);remaining.push(...issues.map(({sectionId})=>sectionId));
          const knownIds=new Set(facts.map(({id})=>id));if(checked.supportedFactIds.some((id)=>!knownIds.has(id)))throw new Error("Local script recheck returned an unknown verified fact ID.");
          validatedFactIdsBySection.set(section.id,new Set([...section.factIds,...checked.supportedFactIds]));cleanupUsages.push(response.usage);
        }
      }
      if(cleanupRemoved){
        generationWarnings.push(`Removed ${cleanupRemoved} exact unsupported factual sentence(s) after local model revision failed; duration may be shorter than requested.`);
        warnings.push(`Removed ${cleanupRemoved} exact unsupported factual sentence(s) after local model revision failed; duration may be shorter than requested.`);
        validationUsage=[...(Array.isArray(validationUsage)?validationUsage:[validationUsage]),...cleanupUsages];
      }
      if(remaining.length)throw new Error("Template script revision still contains unsupported claims in: "+[...new Set(remaining)].join(", ")+". Details: "+JSON.stringify(remainingDetails));
      for(const section of structured.sections){
        const validatedIds=validatedFactIdsBySection.get(section.id);if(!validatedIds)continue;
        section.factIds=[...new Set([...section.factIds,...validatedIds])];
        section.sourceIds=[...new Set(section.factIds.flatMap((id)=>factsById.get(id)?.sourceIds??[]))];
      }
      unsupported=[];
    }
    if (unsupported.length) throw new Error("Template script validation found unsupported sections: " + unsupported.join(", "));
  }
  // Local models can remove most of a historical script during repeated
  // factual review. Recover a traceable draft from the reviewed source copy,
  // keeping each claim once and retaining its original source references.
  const targetDuration=draft.durationAssessment.targetSeconds;
  const rate=config.scriptTemplate.speakingRateWpm??template.speakingRateWpm;
  if(config.providers.llm==="ollama"&&research&&wordCount(structured.cleanNarration)/rate*60<targetDuration*.75){
    const eligible=facts.filter(f=>f.copy[language].trim()&&!productionMetaNarrationSentences([f.copy[language]]).length);
    const spoken=structured.sections.filter(s=>!["opening-cta","closing-cta","opening-hook","intermediate-hooks"].includes(s.id));
    const sourceWords=eligible.reduce((n,f)=>n+wordCount(f.copy[language]),0);
    if(spoken.length&&sourceWords>wordCount(structured.cleanNarration)){
      const groups=spoken.map(()=>[] as typeof eligible);
      eligible.forEach((fact,index)=>groups[Math.min(groups.length-1,Math.floor(index*groups.length/eligible.length))]!.push(fact));
      for(const section of structured.sections){
        const index=spoken.indexOf(section);
        const assigned=index>=0?groups[index]??[]:[];
        section.narration=assigned.map(f=>f.copy[language]);
        section.spokenText=section.narration.join(" ").trim();
        section.factIds=assigned.map(f=>f.id);
        section.sourceIds=[...new Set(assigned.flatMap(f=>f.sourceIds))];
        const target=draft.sections.find(s=>s.id===section.id);
        if(target){target.paragraphs=section.narration;target.facts=section.factIds;target.sourceIds=section.sourceIds;}
      }
      structured.cleanNarration=structured.sections.map(s=>s.spokenText).filter(Boolean).join("\n\n");
      const note="Recovered a source-text draft after local revision shortened the script. Review narrative flow and duration before production.";
      warnings.push(note);structured.factualReview.warnings.push(note);
    }
  }
  const finalWordCount=wordCount(structured.cleanNarration);
  const finalEstimatedSeconds=Math.round(finalWordCount/(config.scriptTemplate.speakingRateWpm??template.speakingRateWpm)*60);
  const targetSeconds=draft.durationAssessment.targetSeconds;
  draft.durationAssessment.estimatedSeconds=finalEstimatedSeconds;
  draft.durationAssessment.recommendShorterVideo=finalEstimatedSeconds<targetSeconds*.75;
  if(draft.durationAssessment.recommendShorterVideo)draft.durationAssessment.recommendation="The evidence-supported script is shorter than the selected target. Add reviewed research or reduce the target; do not pad with unsupported claims.";
  else delete draft.durationAssessment.recommendation;
  draft.usage = {generation: generationResponse.usage, ...(validationUsage !== undefined ? {validation: validationUsage} : {})};
  return {draft, structured, warnings,...(creatorContext.reference?{creatorProfileReference:creatorContext.reference}:{})};
}

export function exportScriptContent(draft: Draft, metadata?: StructuredTemplateScript) {
  const scriptJson = {version: 1, project: {topic: draft.topic, language: draft.language, targetAudience: draft.audience,
    narrationStyle: draft.style, durationAssessment: draft.durationAssessment},
    template: metadata ? {id: metadata.template.id, version: metadata.template.version, snapshot: metadata.template} : null,
    sections: draft.sections.map((item, index) => ({id: item.id, heading: item.heading, narration: item.paragraphs,
      spokenText: item.paragraphs.join(" ").trim(), factIds: item.facts, sourceIds: item.sourceIds,
      hooks: metadata?.sections[index]?.hookAnnotations ?? []})),
    retention: metadata ? {hooks: metadata.hooks, narrativeQuestions: metadata.narrativeQuestions} : null,
    cta: metadata?.cta ?? {spoken: [], links: []}, factualReview: metadata?.factualReview ?? {researchUsed: false, warnings: draft.research.warnings}};
  const markdown = ["# " + draft.topic,
    ...draft.sections.map(({heading, paragraphs, sourceIds, facts}, index) => {
      const notes = metadata?.template.outputFormatting.includeEditorialAnnotations !== false
        ? metadata?.sections[index]?.hookAnnotations.map((type) => `[EDITORIAL: ${type}]`) ?? [] : [];
      const counts = metadata?.template.outputFormatting.includeWordCounts !== false
        ? [`[${wordCount(paragraphs.join(" "))} words]`] : [];
      const references = metadata?.template.outputFormatting.includeSourceReferences !== false && sourceIds.length
        ? [`Sources: ${sourceIds.join(", ")}`, `Fact IDs: ${facts.join(", ")}`] : [];
      const title = metadata?.template.outputFormatting.includeSectionHeadings === false ? [] : ["## " + heading];
      return [...title, ...counts, ...notes, paragraphs.join("\n\n"), ...references].filter(Boolean).join("\n\n");
    }),
    ...(metadata?.cta.links.length ? ["## CTA links (not narration)", ...metadata.cta.links.map(({label, url}) => `- ${label}: ${url}`)] : []),
    ...(draft.research.warnings.length ? ["## Editorial notes (not narration)", ...draft.research.warnings.map((warning) => "- " + warning)] : []),
  ].join("\n\n") + "\n";
  return {markdown, cleanText: metadata?.cleanNarration ?? draft.sections.flatMap(({paragraphs}) => paragraphs).join("\n\n"),
    json: scriptJson, digest: sha256(JSON.stringify(scriptJson))};
}


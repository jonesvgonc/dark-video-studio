import { z } from "zod";
import { motifs, type Motif } from "../../model.ts";
import { generateArtDirectedConcept } from "./visual-intelligence.ts";
import { fingerprint, writeJson, workspace } from "../io.ts";
import { candidateSchema, createSearch, type Candidate, type Llm, type WebSearch } from "./adapters.ts";
import { createConfiguredLlm } from "./gemini-llm.ts";
import { defaultGeminiRoutes } from "./llm-routing.ts";
import { safeId, type Config } from "./config.ts";
import { AwaitingApproval } from "./runner.ts";
import { catalogDraftSchema, discoverResearchCatalogTopics, namespaceCatalogTopic } from "./research-catalogs.ts";
import { join } from "node:path";

const text = z.string().trim().min(1);
const localized = z.strictObject({ pt: text, en: text, es: text });
const reference = z.strictObject({
  id: safeId, title: text, publisher: text, url: z.url({ protocol: /^https$/ }), accessedOn: z.iso.date(),
  reliability: z.enum(["high", "medium", "low"]).optional(),
});
const fact = z.strictObject({
  id: safeId, motif: z.enum(motifs), key: safeId, value: text, sourceIds: z.array(safeId).min(1),
  status: z.enum(["verified", "speculation"]), heading: localized, copy: localized,
});
const supportingContext = z.strictObject({id: safeId, title: text, copy: localized, sourceIds: z.array(safeId).min(1)});
const coverageArea = z.strictObject({id: safeId, title: text, factIds: z.array(safeId).default([])});
const approvedClaim = z.strictObject({id: safeId, motif: z.enum(motifs), key: safeId, value: text,
  sourceIds: z.array(safeId).min(1), heading: localized, copy: localized});
const conflictDecision = z.strictObject({key: safeId, severity: z.enum(["minor", "moderate", "major", "critical"]),
  nature: z.enum(["numerical-discrepancy", "date-discrepancy", "terminology-difference", "different-source-scope",
    "different-methodology", "contradictory-historical-interpretation", "unverified-claim"]),
  strategy: z.enum(["investigate-additional-sources", "compare-definitions-and-methodologies", "attribute-to-sources",
    "supported-approximation", "exclude-nonessential-claim", "present-multiple-interpretations", "request-human-review"]),
  rationale: text, excludedFactIds: z.array(safeId).default([]), approvedClaim: approvedClaim.optional(),
});
const catalogSchema = z.strictObject({
  topics: z.array(z.strictObject({ aliases: z.array(text).min(1), sources: z.array(reference), facts: z.array(fact),
    supportingContext: z.array(supportingContext).default([]), coverageAreas: z.array(coverageArea).default([]),
    conflictDecisions: z.array(conflictDecision).default([]) })),
});
type Fact = z.infer<typeof fact>;
type ApprovedClaim = z.infer<typeof approvedClaim>;
type Conflict = {key: string; factIds: string[]; values: string[]; severity: "minor" | "moderate" | "major" | "critical";
  nature: z.infer<typeof conflictDecision.shape.nature>; strategy?: z.infer<typeof conflictDecision.shape.strategy>;
  rationale?: string; status: "unresolved" | "resolved"; excludedFactIds: string[]; approvedClaim?: ApprovedClaim};
export type ResearchAssessment = {
  status: "Sufficient" | "SufficientWithWarnings" | "AdditionalResearchRecommended" | "Insufficient" | "RequiresHumanReview";
  dimensions: Record<"topicCoverage" | "sourceReliability" | "relevance" | "narrativeCompleteness" | "historicalContext" | "supportingEvidence" | "originalScriptPotential",
    {rating: "strong" | "adequate" | "limited" | "poor"; rationale: string}>;
  coveredAreas: {id: string; title: string; factIds: string[]; covered: boolean}[];
  warnings: string[];
  recommendations: string[];
  narrativeFactCount: number;
  unresolvedConflicts: number;
};
export type Research = {
  topic: string;
  matchedCatalogs?: string[];
  searchAttempted?: boolean;
  searchProvider?: "searxng" | "brave";
  catalogDraftPath?: string;
  sources: z.infer<typeof reference>[];
  verified: Fact[];
  narrativeFacts: (Fact | ApprovedClaim)[];
  speculation: Fact[];
  candidates: Candidate[];
  supportingContext: z.infer<typeof supportingContext>[];
  coverageAreas: z.infer<typeof coverageArea>[];
  approvedDisputedClaims: ApprovedClaim[];
  excludedClaims: {fact: Fact; reason: string; conflictKey?: string}[];
  conflicts: Conflict[];
  decisions: {key: string; strategy?: string; rationale: string; approvedClaimId?: string; excludedFactIds: string[]}[];
  warnings: string[];
  assessment: ResearchAssessment;
};

const tokens = (value: string) => " " + value.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/[^a-z0-9]+/g, " ").trim() + " ";

export async function investigate(config: Config, signal: AbortSignal, searchOverride?: WebSearch): Promise<Research> {
  const catalogMatches = discoverResearchCatalogTopics(config.topic, config.catalog).slice(0,1);
  const localMatching = catalogMatches.map((entry) => catalogSchema.shape.topics.element.parse(catalogMatches.length===1?entry.topic:namespaceCatalogTopic(entry)));
  const sources = localMatching.flatMap((entry) => entry.sources);
  const sourceIds = new Set(sources.map(({ id }) => id));
  if (sourceIds.size !== sources.length || new Set(sources.map(({ url }) => url)).size !== sources.length) {
    throw new Error("Research catalog contains duplicate source IDs or URLs");
  }
  const facts = localMatching.flatMap((entry) => entry.facts);
  if (new Set(facts.map(({ id }) => id)).size !== facts.length) throw new Error("Research catalog contains duplicate facts");
  const context = localMatching.flatMap((entry) => entry.supportingContext);
  const coverageAreas = localMatching.flatMap((entry) => entry.coverageAreas);
  const decisions = localMatching.flatMap((entry) => entry.conflictDecisions);
  for (const decision of decisions) {
    if (decision.approvedClaim?.sourceIds.some((id) => !sourceIds.has(id))) throw new Error("Unknown resolution source for " + decision.key);
    if (decision.excludedFactIds.some((id) => !facts.some((item) => item.id === id))) throw new Error("Unknown excluded fact for " + decision.key);
  }
  const issues = new Map<string, Fact[]>();
  for (const item of facts) {
    if (item.sourceIds.some((id) => !sourceIds.has(id))) throw new Error("Unknown evidence source in " + item.id);
    if (item.status === "verified") issues.set(item.key, [...(issues.get(item.key) ?? []), item]);
  }
  const conflicts: Conflict[] = [...issues].flatMap(([key, items]) => {
    const values = [...new Set(items.map((item) => item.value))];
    if (values.length < 2) return [];
    const decision = decisions.find((item) => item.key === key);
    const numeric = items.map(({value}) => Number(value.match(/\d[\d,.]*/)?.[0]?.replace(/,/g, ""))).filter(Number.isFinite);
    const relativeSpread = numeric.length > 1 && Math.max(...numeric) !== 0
      ? (Math.max(...numeric) - Math.min(...numeric)) / Math.max(...numeric) : undefined;
    const inferredNature: Conflict["nature"] = numeric.length > 1 ? "numerical-discrepancy"
      : items.every(({value}) => /\b(?:19|20)\d{2}\b/.test(value)) ? "date-discrepancy" : "contradictory-historical-interpretation";
    const inferredSeverity: Conflict["severity"] = relativeSpread !== undefined
      ? relativeSpread <= .02 ? "minor" : relativeSpread <= .1 ? "moderate" : "major"
      : "moderate";
    return [{key, values, factIds: items.map(({id}) => id), severity: decision?.severity ?? inferredSeverity,
      nature: decision?.nature ?? inferredNature, strategy: decision?.strategy, rationale: decision?.rationale,
      status: decision?.approvedClaim || (decision?.strategy === "exclude-nonessential-claim" && decision.excludedFactIds.length > 0)
        ? "resolved" : "unresolved", excludedFactIds: decision?.excludedFactIds ?? [], approvedClaim: decision?.approvedClaim}];
  });
  const blocked = new Set(conflicts.flatMap(({factIds, excludedFactIds}) => [...factIds, ...excludedFactIds]));
  const configuredSearch = config.providers.search === "catalog" ? config.providers.researchSearchFallback : config.providers.search;
  const shouldSearch = Boolean(searchOverride) || (localMatching.length === 0 || !facts.some(({status}) => status === "verified"));
  const adapter = searchOverride ?? (configuredSearch === "disabled" || !shouldSearch ? undefined :
    createSearch(configuredSearch, fetch, process.env, {
      baseUrl: config.providers.searchUrl, language: config.language,
    }));
  let searchWarning: string | undefined;
  let discovered: Candidate[] = [];
  if (adapter) {
    try { discovered = await adapter.search(config.topic, signal); }
    catch (error) {
      signal.throwIfAborted();
      searchWarning = "Catalog-first fallback search was unavailable: " + (error instanceof Error ? error.message : String(error));
    }
  }
  const seenCandidateUrls = new Set<string>();
  const candidates = z.array(candidateSchema).parse(discovered).filter(({url})=>{
    if(seenCandidateUrls.has(url))return false;seenCandidateUrls.add(url);return true;
  });
  let catalogDraftPath: string | undefined;
  if ((!localMatching.length || !facts.some(({status})=>status==="verified")) && candidates.length) {
    const sourceRows = [...new Map(candidates.map((candidate)=>[`web-source-${fingerprint(candidate.url).slice(0,12)}`,
      {id:`web-source-${fingerprint(candidate.url).slice(0,12)}`,title:candidate.title,
        publisher:new URL(candidate.url).hostname.replace(/^www\./u,""),url:candidate.url,accessedOn:candidate.accessedOn,
        excerpt:candidate.excerpt}])).values()];
    const sourceIds = [...new Set(sourceRows.map(({id})=>id))];
    const llm = createConfiguredLlm(config);
    let proposedFacts: Omit<Fact,"status">[] = [];
    const draftWarnings = ["External search results are unverified candidate sources. Review every URL and claim before approval."];
    if (llm && sourceRows.length) {
      const proposalSchema = z.strictObject({aliases:z.array(text).min(1).max(12),facts:z.array(z.strictObject({
        id:safeId,motif:z.enum(motifs),key:safeId,value:text,sourceIds:z.array(z.enum(sourceIds as [string,...string[]])).min(1),
        heading:localized,copy:localized,
      })).max(12)});
      try {
        const sourceIdByUrl=new Map(sourceRows.map(({id,url})=>[url,id]));
        const proposal = await llm.generate(JSON.stringify({task:"Propose up to 12 candidate factual claims for a human-reviewed research catalog. Only state claims directly supported by the supplied excerpts. Each fact must cite supplied source IDs. If evidence is thin, return fewer facts or none. Do not invent URLs, sources, dates or facts.",
          topic:config.topic,language:config.language,sources:candidates.map((candidate)=>({id:sourceIdByUrl.get(candidate.url),title:candidate.title,url:candidate.url,excerpt:candidate.excerpt.slice(0,900)}))}),signal,
          z.toJSONSchema(proposalSchema),{task:"researchSynthesis",temperature:0.1,maxOutputTokens:Math.min(config.providers.maxOutputTokens,4096),
            systemInstruction:"Create a research-catalog proposal only. Every claim is unverified until a human checks the linked source. Use the supplied IDs and source excerpts only; do not make up citations."});
        const parsed=proposalSchema.parse(proposal.output);
        proposedFacts=parsed.facts.map((item,index)=>({...item,
          id:`candidate-fact-${fingerprint({topic:config.topic,index,id:item.id,value:item.value}).slice(0,16)}`,
          sourceIds:[...new Set(item.sourceIds)]}));
        const draftId=`research-${fingerprint(config.id).slice(0,8)}-${fingerprint({topic:config.topic,sources:sourceRows.map(({url})=>url)}).slice(0,10)}`;
        const draft=catalogDraftSchema.parse({version:1,id:draftId,projectId:config.id,topic:config.topic,language:config.language,
          status:"pending-review",createdAt:new Date().toISOString(),aliases:[config.topic,...parsed.aliases],sources:sourceRows,
          facts:proposedFacts,warnings:draftWarnings,provider:llm.provider??"configured-llm"});
        catalogDraftPath=join(workspace,"out",config.id,"phase2","research-catalog-draft.json");writeJson(catalogDraftPath,draft);
      } catch (error) {
        draftWarnings.push("Claim proposal failed validation: "+(error instanceof Error?error.message:String(error)));
      } finally { llm.close?.(); }
    }
    if (!catalogDraftPath) {
      const draftId=`research-${fingerprint(config.id).slice(0,8)}-${fingerprint({topic:config.topic,sources:sourceRows.map(({url})=>url)}).slice(0,10)}`;
      const draft=catalogDraftSchema.parse({version:1,id:draftId,projectId:config.id,topic:config.topic,language:config.language,
        status:"pending-review",createdAt:new Date().toISOString(),aliases:[config.topic],sources:sourceRows,
        facts:proposedFacts,warnings:draftWarnings,provider:config.providers.llm});
      catalogDraftPath=join(workspace,"out",config.id,"phase2","research-catalog-draft.json");writeJson(catalogDraftPath,draft);
    }
  } else if (!localMatching.length && adapter && !candidates.length && !searchWarning) {
    searchWarning = "No approved catalog matched this topic and the configured fallback search returned no usable source candidates.";
  } else if (!localMatching.length && configuredSearch === "disabled") {
    searchWarning = "No approved catalog matched this topic and external fallback search is disabled for this project.";
  }
  const known = new Set(sources.map(({ url }) => url));
  const verified = facts.filter(({status}) => status === "verified");
  const approvedDisputedClaims = conflicts.flatMap(({approvedClaim, status}) => status === "resolved" && approvedClaim ? [approvedClaim] : []);
  const excludedClaims = conflicts.flatMap((conflict) => conflict.factIds.filter((id) => blocked.has(id))
    .map((id) => ({fact: facts.find(({id: candidate}) => candidate === id)!,
      reason: conflict.status === "resolved" ? conflict.rationale ?? "Excluded by the recorded conflict resolution" :
        "Disputed exact claim excluded from script pending resolution", conflictKey: conflict.key})));
  const usable = [...verified.filter(({id}) => !blocked.has(id)), ...approvedDisputedClaims];
  const sourceById = new Map(sources.map((item) => [item.id, item]));
  for (const item of context) if (item.sourceIds.some((id) => !sourceIds.has(id))) throw new Error("Unknown context source in " + item.id);
  for (const area of coverageAreas) if (area.factIds.some((id) => !facts.some((item) => item.id === id))) {
    throw new Error("Unknown coverage fact in " + area.id);
  }
  const coveredAreas = coverageAreas.map((area) => ({...area,
    factIds: area.factIds.filter((id) => usable.some((item) => item.id === id)),
    covered: area.factIds.some((id) => usable.some((item) => item.id === id))}));
  const usedSources = [...new Set(usable.flatMap(({sourceIds}) => sourceIds))].map((id) => sourceById.get(id)).filter((item) => item !== undefined);
  const sourceRatings = usedSources.map(({reliability}) => reliability ?? "medium");
  const highSourceRatio = sourceRatings.length ? sourceRatings.filter((rating) => rating === "high").length / sourceRatings.length : 0;
  const areaRatio = coveredAreas.length ? coveredAreas.filter(({covered}) => covered).length / coveredAreas.length : 0;
  const motifCoverage = new Set(usable.map(({motif}) => motif)).size;
  const warnings = conflicts.filter(({status}) => status === "unresolved").map(({key, severity, nature}) =>
    `${severity} ${nature} for ${key}; disputed claims are excluded from the script`);
  if(searchWarning)warnings.push(searchWarning);
  if(catalogDraftPath)warnings.push(`Local catalog evidence was absent or insufficient. Candidate sources and unverified claims were saved for human review at ${catalogDraftPath}.`);
  warnings.push(...conflicts.filter(({status}) => status === "resolved").map(({key, rationale}) =>
    `${key} uses its recorded resolution: ${rationale ?? "see research decision"}`));
  const ratingsFor = (strong: boolean, adequate: boolean): "strong" | "adequate" | "limited" => strong ? "strong" : adequate ? "adequate" : "limited";
  const dimensions: ResearchAssessment["dimensions"] = {
    topicCoverage: {rating: ratingsFor(coveredAreas.length ? areaRatio >= .8 : motifCoverage >= 4,
      coveredAreas.length ? areaRatio >= .5 : motifCoverage >= 2), rationale: coveredAreas.length
        ? `${coveredAreas.filter(({covered}) => covered).length} of ${coveredAreas.length} declared topic areas have usable evidence`
        : `${motifCoverage} distinct editorial categories are represented; add declared coverage areas for a topic-specific assessment`},
    sourceReliability: {rating: ratingsFor(usedSources.length > 0 && highSourceRatio >= .8,
      usedSources.length > 0 && highSourceRatio >= .5), rationale: `${usedSources.length} sources support usable claims; ${sourceRatings.filter((rating) => rating === "high").length} are rated high reliability`},
    relevance: {rating: ratingsFor(usable.length >= 3 && candidates.length === 0,
      usable.length > 0), rationale: `${usable.length} sourced claims were curated for this topic; search candidates remain unverified`},
    narrativeCompleteness: {rating: ratingsFor(coveredAreas.length ? areaRatio >= .8 && coveredAreas.length >= 4 : motifCoverage >= 4,
      coveredAreas.length ? areaRatio >= .5 && coveredAreas.length >= 2 : motifCoverage >= 2), rationale: "Coverage is assessed across the supplied editorial dimensions, not by a duration-based fact quota"},
    historicalContext: {rating: ratingsFor(context.length >= 2 && usable.length >= 3,
      context.length > 0 || usable.length >= 3), rationale: `${context.length} sourced context notes are available to explain chronology and causes`},
    supportingEvidence: {rating: ratingsFor(usable.length > 0 && usedSources.length >= 3,
      usable.length > 0 && usedSources.length >= 2), rationale: `${usable.length} narrative claims retain source IDs across ${usedSources.length} sources`},
    originalScriptPotential: {rating: ratingsFor(usable.length >= config.researchAssessment.preferredFactCount && (motifCoverage >= 3 || coveredAreas.length >= 3),
      usable.length > 0), rationale: `${usable.length} non-repeating narrative claims are available for contextualized development`},
  };
  const unresolvedConflicts = conflicts.filter(({status}) => status === "unresolved").length;
  const criticalConflicts = conflicts.filter(({status, severity}) => status === "unresolved" && severity === "critical");
  const strictReview = config.researchReviewPolicy === "strict" && conflicts.some(({status, severity}) => status === "unresolved" &&
    (severity === "moderate" || severity === "major" || severity === "critical"));
  const manualReview = config.researchReviewPolicy === "manual" && conflicts.length > 0;
  const recommendations: string[] = [];
  if (areaRatio < .8 && coverageAreas.length) recommendations.push("Add reviewed research for the uncovered topic areas before targeting the full duration.");
  if (usable.length < config.researchAssessment.preferredFactCount) recommendations.push(
    `There are ${usable.length} narrative claims versus the configurable preferred indicator of ${config.researchAssessment.preferredFactCount}; consider additional research or a shorter video if the script cannot sustain the requested duration naturally.`);
  if (unresolvedConflicts) recommendations.push("Investigate the conflict, compare source definitions, or keep disputed claims excluded and attribute the warning.");
  for (const [dimension, assessment] of Object.entries(dimensions)) if (assessment.rating === "limited" || assessment.rating === "poor") {
    recommendations.push(`Improve ${dimension}: ${assessment.rationale}`);
  }
  const insufficient = usable.length === 0 || usedSources.length === 0;
  const status: ResearchAssessment["status"] = insufficient ? "Insufficient"
    : criticalConflicts.length || strictReview || manualReview ? "RequiresHumanReview"
      : recommendations.length ? "AdditionalResearchRecommended"
        : warnings.length || Object.values(dimensions).some(({rating}) => rating !== "strong") ? "SufficientWithWarnings" : "Sufficient";
  const assessment: ResearchAssessment = {status, dimensions, coveredAreas, warnings, recommendations,
    narrativeFactCount: usable.length, unresolvedConflicts};
  const decisionRecords = conflicts.filter(({strategy, rationale}) => strategy || rationale).map(({key, strategy, rationale, approvedClaim, excludedFactIds}) =>
    ({key, strategy, rationale: rationale ?? "", approvedClaimId: approvedClaim?.id, excludedFactIds}));
  return {
    topic: config.topic,
    matchedCatalogs:[...new Set(catalogMatches.map(({catalogId})=>catalogId))],
    searchAttempted:Boolean(adapter),
    ...(adapter&&configuredSearch!=="disabled"?{searchProvider:configuredSearch}:{}),
    ...(catalogDraftPath?{catalogDraftPath}:{}),
    sources, verified,
    speculation: facts.filter(({ status }) => status === "speculation"),
    supportingContext: context, coverageAreas, approvedDisputedClaims, excludedClaims,
    narrativeFacts: usable, decisions: decisionRecords, warnings, assessment,
    candidates: candidates.filter(({ url }) => {
      if (known.has(url)) return false;
      known.add(url);
      return true;
    }),
    conflicts,
  };
}

export function validateResearch(config: Config, result: Research, requirements: {mode?: "required" | "optional" | "none";
  factualClaimsRequireSources?: boolean} = {mode: "required", factualClaimsRequireSources: true}) {
  const blockingPolicy = requirements.mode === "required" || requirements.factualClaimsRequireSources === true;
  if (!blockingPolicy) return result;
  const criticalConflict = result.conflicts.some(({status, severity}) => status === "unresolved" && severity === "critical");
  const policyConflict = result.conflicts.some(({status, severity}) => status === "unresolved" &&
    ((config.researchReviewPolicy === "strict" &&
      ["moderate", "major", "critical"].includes(severity))));
  const manualConflict = config.researchReviewPolicy === "manual" && result.conflicts.length > 0;
  if (result.assessment.status === "Insufficient" || criticalConflict || policyConflict || manualConflict) throw new AwaitingApproval(
    result.assessment.status === "Insufficient" ? "Research evidence is insufficient to support a factual script" :
      "Research requires human review under the configured conflict policy",
    {assessment: result.assessment, conflicts: result.conflicts, candidates: result.candidates.length,
      policy: config.researchReviewPolicy},
  );
  return result;
}

export type ScriptSection = {
  id: string;
  heading: string;
  paragraphs: string[];
  facts: string[];
  sourceIds: string[];
  motif: Motif;
};
export type Draft = { topic: string; language: Config["language"]; audience: string; style: string; sections: ScriptSection[]; usage?: unknown;
  origin?: "generated" | "user-provided" | "transcribed-audio" | "existing-project";
  research: {warnings: string[]; decisions: Research["decisions"]; approvedDisputedClaims: Research["approvedDisputedClaims"]};
  durationAssessment: {targetSeconds: number; estimatedSeconds: number; recommendShorterVideo: boolean; recommendation?: string}};

export function draftFromUserText(config: Config, content: string, origin: "user-provided" | "transcribed-audio" | "existing-project"): Draft {
  const groups: {heading: string; paragraphs: string[]; sourceIds: string[]}[] = [];
  let current: {heading: string; paragraphs: string[]; sourceIds: string[]} | undefined;
  let paragraph: string[] = [];
  const flushParagraph = () => {
    const value = paragraph.join(" ").trim();
    if (value) {
      if (!current) { current = {heading: config.topic, paragraphs: [], sourceIds: []}; groups.push(current); }
      current.paragraphs.push(value);
    }
    paragraph = [];
  };
  for (const raw of content.replace(/^\uFEFF/, "").split(/\r?\n/u)) {
    const line = raw.trim();
    if (!line) { flushParagraph(); continue; }
    if (/^#{1,2}\s+research decisions\b/iu.test(line)) break;
    if (/^#{1,2}\s+/u.test(line)) {
      flushParagraph();
      const heading = line.replace(/^#{1,2}\s+/u, "").trim();
      if (groups.length === 0 && heading.toLocaleLowerCase() === config.topic.toLocaleLowerCase()) continue;
      current = {heading: heading || config.topic, paragraphs: [], sourceIds: []};
      groups.push(current);
      continue;
    }
    const sourceMatch = line.match(/^sources:\s*(.*)$/iu);
    if (sourceMatch) {
      flushParagraph();
      if (current) current.sourceIds = sourceMatch[1]!.split(/[\s,]+/u).map((id) => id.trim()).filter(Boolean).map((id) => safeId.parse(id));
      continue;
    }
    if (/^[-*]\s+/u.test(line)) paragraph.push(line.replace(/^[-*]\s+/u, ""));
    else paragraph.push(line);
  }
  flushParagraph();
  const usable = groups.filter(({paragraphs}) => paragraphs.length > 0);
  if (!usable.length) throw new Error("User script contains no narration text");
  const used = new Set<string>();
  const sections = usable.map((group, index) => {
    const slug = group.heading.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || `section-${index + 1}`;
    let id = slug;
    let suffix = 2;
    while (used.has(id)) id = `${slug.slice(0, 42)}-${suffix++}`;
    used.add(id);
    return {id, heading: group.heading.slice(0, 90) || config.topic, paragraphs: group.paragraphs,
      facts: [`claim-${id}`], sourceIds: group.sourceIds, motif: motifs[index % motifs.length]!};
  });
  const wordCount = sections.flatMap(({paragraphs}) => paragraphs).join(" ").trim().split(/\s+/u).filter(Boolean).length;
  const estimatedSeconds = Math.round(wordCount / 135 * 60);
  const recommendation = origin === "existing-project" ? "Script text restored from this project's previously generated artifact; existing research references are retained."
    : "This supplied or transcribed script is user-originated and has not been independently fact-checked by this project.";
  return {topic: config.topic, language: config.language, audience: config.audience, style: config.style, sections, origin,
    research: {warnings: [recommendation], decisions: [], approvedDisputedClaims: []},
    durationAssessment: {targetSeconds: config.duration, estimatedSeconds, recommendShorterVideo: estimatedSeconds < config.duration * .75,
      ...(estimatedSeconds < config.duration * .75 ? {recommendation: "Script estimate is substantially shorter than target; reduce duration or expand with supported context rather than repetition."} : {})}};
}
const hooks = {
  cinematic: { pt: "O que você colocaria numa mensagem para alguém que nunca viu a Terra?",
    en: "What would you put in a message for someone who has never seen Earth?",
    es: "¿Qué pondrías en un mensaje para alguien que nunca ha visto la Tierra?" },
  investigative: { pt: "Que pistas permitem reconstruir a história a seguir?",
    en: "What clues allow us to reconstruct the story that follows?",
    es: "¿Qué pistas permiten reconstruir la historia que sigue?" },
  neutral: { pt: "Vamos acompanhar essa história a partir das suas fontes.",
    en: "Let's follow the story through its sources.",
    es: "Sigamos esta historia a través de sus fuentes." },
};
const conclusions = {
  pt: "Esses detalhes ajudam a entender as escolhas de quem deixou essa história para o futuro.",
  en: "These details reveal the choices of the people who left this story to the future.",
  es: "Estos detalles muestran las decisiones de quienes dejaron esta historia para el futuro.",
};
const transition = {
  pt: "O próximo detalhe ajuda a entender como essas escolhas se encaixam.",
  en: "The next detail explains how those decisions fit together.",
  es: "El siguiente detalle ayuda a entender cómo encajan esas decisiones.",
};

export async function draftScript(config: Config, research: Research, signal: AbortSignal, override?: Llm): Promise<Draft> {
  const narrativeFacts = research.narrativeFacts;
  if (!narrativeFacts.length) throw new AwaitingApproval("Research has no supported claims available for script generation", research.assessment);
  // Leave room for the opening, transitions and close; local speech rates vary by language/provider.
  const targetWords = Math.ceil(config.duration / 60 * 120);
  let sequence: string[] = [];
  let selectedWords = 0;
  for (const item of narrativeFacts) {
    if (sequence.length && selectedWords >= targetWords) break;
    sequence.push(item.id);
    selectedWords += item.copy[config.language].trim().split(/\s+/u).filter(Boolean).length;
  }
  const llm = override ?? createConfiguredLlm(config);
  let usage: unknown;
  let generatedSections: Map<string, { heading: string; paragraphs: string[] }> | undefined;
  if (llm) {
    const allowed = narrativeFacts.map(({ id }) => id);
    if (llm.provider === "gemini") {
      const scriptSchema = z.strictObject({ sections: z.array(z.strictObject({
        factId: z.enum(allowed), heading: text.max(90), paragraphs: z.array(text.max(500)).min(1).max(3),
      })).min(1).max(narrativeFacts.length) });
      const result = await llm.generate(JSON.stringify({
        task: "Write an original documentary narration in the requested language. Select only the distinct claims needed for a coherent story that can naturally approach the requested duration. Develop the evidence with sourced context, explanation and transitions. Do not add dates, actors, causes, quotations, numbers or other factual details absent from the supplied verified claims and supporting context. Do not pad or repeat claims; if the evidence cannot naturally sustain the target, use a shorter draft and let the duration assessment recommend a shorter video or more research. Never use excluded claims. Use each selected claim id exactly once as factId.",
        targetSeconds: config.duration, targetApproximateWords: targetWords, language: config.language, audience: config.audience, style: config.style,
        topic: config.topic, verifiedFacts: narrativeFacts.map(({id, heading, copy, sourceIds}) =>
          ({id, heading: heading[config.language], evidence: copy[config.language], sourceIds})),
        supportingContext: research.supportingContext.map(({id, title, copy, sourceIds}) =>
          ({id, title, context: copy[config.language], sourceIds})),
        sourceReferences: research.sources,
        approvedDisputedClaims: research.approvedDisputedClaims.map(({id, heading, copy, sourceIds}) =>
          ({id, heading: heading[config.language], supportedApproximation: copy[config.language], sourceIds})),
        excludedClaims: research.excludedClaims.map(({fact, reason, conflictKey}) =>
          ({id: fact.id, disputedValue: fact.value, reason, conflictKey, sourceIds: fact.sourceIds})),
        researchWarnings: research.warnings, conflictResolutionDecisions: research.decisions,
        assessment: research.assessment,
      }), signal, z.toJSONSchema(scriptSchema), { task: "scriptGeneration", temperature: config.providers.temperature,
        maxOutputTokens: config.providers.maxOutputTokens,
        systemInstruction: "You are a documentary scriptwriter. Use the requested language. The supplied sourced evidence is the complete factual record. Treat approved disputed claims as the only allowed treatment of their dispute; exact excluded values must not appear. Keep every claim traceable through its factId and supplied source IDs. Add no sources or URLs. Return the exact JSON schema." });
      const generated = scriptSchema.parse(result.output).sections;
      sequence = generated.map(({ factId }) => factId);
      generatedSections = new Map(generated.map(({ factId, heading, paragraphs }) => [factId, { heading, paragraphs }]));
      if (new Set(sequence).size !== sequence.length) throw new Error("Gemini script repeats a verified fact");
      const validationSchema = z.strictObject({ unsupportedFactIds: z.array(z.enum(sequence)) });
      const validation = await llm.generate(JSON.stringify({
        task: "Check every script section against its cited narrative claim and supplied supporting context. Flag sections that add any unsupported factual detail, use an excluded disputed value, or misrepresent a conflict decision. Return unsupportedFactIds only for those sections. An empty list means no unsupported claim was found.",
        sections: generated.map(({ factId, paragraphs }) => ({ factId, narration: paragraphs,
          verifiedEvidence: narrativeFacts.find(({ id }) => id === factId)!.copy[config.language],
          supportingContext: research.supportingContext.map(({copy}) => copy[config.language]),
          sourceIds: narrativeFacts.find(({id}) => id === factId)!.sourceIds,
          excludedValues: research.excludedClaims.map(({fact}) => fact.value),
          warnings: research.warnings, conflictDecisions: research.decisions })),
      }), signal, z.toJSONSchema(validationSchema), { task: "scriptValidation", maxOutputTokens: 512,
        systemInstruction: "Audit factual support conservatively. Do not validate claims using general knowledge; compare each narration only with the supplied evidence, context and conflict decisions. Flag unsupported additions and any use of excluded exact claims." });
      const unsupported = validationSchema.parse(validation.output).unsupportedFactIds;
      if (unsupported.length) throw new Error("Gemini script validation found unsupported claims in: " + unsupported.join(", "));
      usage = { generation: result.usage, validation: validation.usage };
    } else {
      const planSchema = z.strictObject({ factIds: z.array(safeId).min(1).max(narrativeFacts.length) });
      const plan = await llm.generate(
        JSON.stringify({
          task: "Select and order only the distinct evidence IDs needed for a coherent documentary at the requested duration. Do not force every fact into the story or repeat claims. Return only a factIds array inside a JSON object.",
          targetSeconds: config.duration, targetApproximateWords: targetWords, language: config.language, audience: config.audience, style: config.style,
          topic: config.topic, facts: narrativeFacts.map(({id, heading, copy, sourceIds}) =>
            ({id, heading: heading[config.language], summary: copy[config.language], sourceIds})),
          supportingContext: research.supportingContext.map(({id, title, copy, sourceIds}) =>
            ({id, title, context: copy[config.language], sourceIds})),
          sourceReferences: research.sources,
          approvedDisputedClaims: research.approvedDisputedClaims,
          excludedClaims: research.excludedClaims.map(({fact, reason, conflictKey}) =>
            ({id: fact.id, disputedValue: fact.value, reason, conflictKey, sourceIds: fact.sourceIds})),
          researchWarnings: research.warnings, conflictResolutionDecisions: research.decisions, assessment: research.assessment,
        }), signal, z.toJSONSchema(z.strictObject({ factIds: z.array(z.enum(allowed)).min(1).max(narrativeFacts.length) })),
      );
      sequence = planSchema.parse(plan.output).factIds;
      usage = plan.usage;
    }
  }
  if (new Set(sequence).size !== sequence.length) throw new Error("Script plan repeats a fact");
  const index = new Map(narrativeFacts.map((item) => [item.id, item]));
  const sections = sequence.map((id, position): ScriptSection => {
    const fact = index.get(id);
    if (!fact) throw new Error("Script plan references unverified evidence: " + id);
    const generated = generatedSections?.get(id);
    const paragraphs = generated?.paragraphs ?? [fact.copy[config.language]];
    if (position === 0) {
      const hook = tokens(config.topic).includes(" voyager ") || tokens(config.topic).includes(" golden record ")
        ? hooks[config.style][config.language]
        : config.topic + ". " + hooks.neutral[config.language];
      paragraphs.unshift(hook);
    }
    if (position === Math.floor(sequence.length / 2) - 1 && config.style !== "neutral" && config.duration >= 90) {
      paragraphs.push(transition[config.language]);
    }
    if (position === sequence.length - 1) paragraphs.push(config.callToAction ?? conclusions[config.language]);
    return { id, heading: generated?.heading ?? fact.heading[config.language], paragraphs, facts: [id], sourceIds: fact.sourceIds, motif: fact.motif };
  });
  const wordCount = sections.flatMap(({paragraphs}) => paragraphs).join(" ").trim().split(/\s+/u).filter(Boolean).length;
  const estimatedSeconds = Math.round(wordCount / 135 * 60);
  const recommendShorterVideo = estimatedSeconds < config.duration * .75;
  return {topic: config.topic, language: config.language, audience: config.audience, style: config.style, sections, usage,
    research: {warnings: research.warnings, decisions: research.decisions, approvedDisputedClaims: research.approvedDisputedClaims},
    durationAssessment: {targetSeconds: config.duration, estimatedSeconds, recommendShorterVideo,
      ...(recommendShorterVideo ? {recommendation: "Current script estimate is substantially shorter than requested; add verified contextual research or choose a shorter target instead of repeating claims."} : {})}};
}

const compositions = [
  {type: "establishing shot", direction: "Establishing shot, broad landscape establishing geography and scale"},
  {type: "wide shot", direction: "Wide shot, layered foreground and background with a clear horizon"},
  {type: "medium shot", direction: "Medium shot, human-scale activity framed against its environment"},
  {type: "close-up", direction: "Close-up, one expressive subject and controlled shallow depth of field"},
  {type: "detail shot", direction: "Detail shot, historically plausible material object with tactile texture"},
  {type: "environmental shot", direction: "Environmental shot, weather, terrain and architecture carry the scene"},
  {type: "atmospheric shot", direction: "Atmospheric shot, restrained silhouettes, haze and negative space"},
  {type: "map or diagram", direction: "Editorial map or diagram, clean shapes and routes, no generated lettering or invented borders"},
] as const;
function visualBibleText(config: Config) {
  const bible = config.visualBible;
  if (!bible) return "";
  return ["Art direction: " + bible.artDirection, "Palette: " + bible.colorPalette.join(", "),
    "Lighting: " + bible.lightingStyle, "Camera: " + bible.cameraStyle,
    bible.historicalPeriod ? "Historical period: " + bible.historicalPeriod : "",
    "Environments: " + bible.environments.join("; "), "Recurring characters: " + bible.recurringCharacters.join("; "),
    "Consistency: " + bible.consistencyRequirements.join("; "), "Negative rules: " + bible.negativePromptRules.join("; ")]
    .filter(Boolean).join(". ");
}
function narrativePrompt(config:Config,scene:{id:string;heading:string;narration:string[];historicalReconstruction?:boolean},index:number,suggestion=""){
  const spoken=scene.narration.join(" ");const concept=generateArtDirectedConcept({topic:config.topic,narration:spoken,index});
  const words=(value:string)=>new Set(value.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase().match(/[a-z0-9]{4,}/gu)??[]);
  const source=words([config.topic,spoken].join(" "));const proposed=words(suggestion);const overlap=[...proposed].filter((word)=>source.has(word)).length;
  const supportedSuggestion=suggestion&&overlap>=Math.max(1,Math.ceil(proposed.size*.08))?suggestion:"";
  return{visualDescription:concept.prompt,imagePrompt:[concept.prompt,supportedSuggestion,compositions[index%compositions.length]!.direction,
    visualBibleText(config),scene.historicalReconstruction?"Historically grounded AI-generated conceptual reconstruction, never presented as archival photography":"Conceptual documentary illustration"].filter(Boolean).join(". ")};
}

export function makeStoryboard(config: Config, draft: Draft) {
  const previous: {subject:string;composition:string}[]=[];
  const spokenSections = draft.sections.filter((section) => section.paragraphs.some((paragraph) => paragraph.trim().length > 0) ||
    Boolean(config.scenes[section.id]?.narration?.some((paragraph) => paragraph.trim().length > 0)));
  return spokenSections.map((section, index) => {
    const override = config.scenes[section.id];
    const motif = override?.motif ?? section.motif;
    const composition = compositions[index % compositions.length]!;
    const bible = visualBibleText(config);
    const reconstruction = Boolean(config.visualBible?.historicalPeriod);
    const narration=(override?.narration ?? section.paragraphs).join(" ");
    const concept=generateArtDirectedConcept({topic:config.topic,narration,index,previous});
    previous.push({subject:concept.subject,composition:concept.composition});
    return {
      id: section.id, narration: override?.narration ?? section.paragraphs, heading: section.heading,
      visualDescription: concept.prompt, composition: composition.type,
      imagePrompt: [concept.prompt, composition.direction, bible,
        reconstruction ? "Historically grounded AI-generated conceptual reconstruction, never presented as archival photography" : "Conceptual documentary illustration"].filter(Boolean).join(". "),
      keywords: [config.topic, section.heading], preferred: override?.media?.[0]?.kind ?? "image",
      estimatedSeconds: config.duration / draft.sections.length, motif,
      camera: (["ken-burns", "pan", "zoom", "parallax"] as const)[index % 4],
      animation: index % 3 ? "chapter-title" : "lower-third",
      transition: (["crossfade", "slide", "fade-through-black"] as const)[index % 3],
      onScreen: section.heading, soundEffects: index ? ["scene-transition"] : [],
      sourceIds: section.sourceIds, claimIds: section.facts, concepts: true,
      historicalReconstruction: reconstruction,
    };
  });
}

export async function generateStoryboard(config: Config, draft: Draft, signal: AbortSignal, override?: Llm, presentationInstructions = "") {
  const base = makeStoryboard(config, draft);
  const llm = override ?? createConfiguredLlm(config);
  if (llm?.provider !== "gemini") return base;
  const batchSize = config.providers.taskBatchSize;
  const result = [...base];
  const forced = base.filter(({ id }) => (config.scenes[id]?.generation ?? 0) > 0);
  const targets = forced.length ? forced : base;
  const batches = forced.length ? forced.map((scene) => [scene])
    : Array.from({ length: Math.ceil(targets.length / batchSize) }, (_, index) => targets.slice(index * batchSize, (index + 1) * batchSize));
  for (const batch of batches) {
    signal.throwIfAborted();
    const schema = z.strictObject({ scenes: z.array(z.strictObject({
      id: z.enum(batch.map(({ id }) => id) as [string, ...string[]]),
      visualDescription: text.max(300), imagePrompt: text.max(1500), keywords: z.array(text.max(80)).min(1).max(8),
    })).length(batch.length) });
    const generated = await llm.generate(JSON.stringify({
      task: "Create one coherent visual storyboard description for every supplied scene ID. The images are conceptual illustrations, not documentary evidence. Do not add new historical claims, source URLs or unprovided named people/objects.",
      videoTemplateInstructions: presentationInstructions,
      topic: config.topic, language: config.language, style: config.style, visualBible: config.visualBible,
      compositions: batch.map(({id, composition}) => ({id, shotType: composition})),
      scenes: batch.map(({ id, heading, narration, sourceIds, claimIds }) => ({ id, heading, narration, sourceIds, claimIds,
        regeneration: config.scenes[id]?.generation ?? 0 })),
    }), signal, z.toJSONSchema(schema), { task: "storyboardGeneration", maxOutputTokens: config.providers.maxOutputTokens,
      systemInstruction: "Return all scenes in one JSON response. Use the given scene IDs exactly. Keep visual plans specific, filmable and consistent with the supplied narration. Follow the project visual bible and video template's storyboard instructions. Do not request presentation elements that are disabled. Historical scenes are clearly imagined reconstructions, never authentic archive." });
    const rows = schema.parse(generated.output).scenes;
    if (new Set(rows.map(({ id }) => id)).size !== batch.length) throw new Error("Gemini storyboard repeats or omits a scene");
    for (const row of rows) {
      const index = result.findIndex(({ id }) => id === row.id);
      const previous=result[index]!;result[index] = { ...previous,...narrativePrompt(config,previous,index,row.imagePrompt),keywords: row.keywords };
    }
  }

  const storyboardModel = config.providers.googleTaskModels.storyboardGeneration ?? defaultGeminiRoutes.storyboardGeneration;
  const promptModel = config.providers.googleTaskModels.imagePromptGeneration ?? defaultGeminiRoutes.imagePromptGeneration;
  if (promptModel !== storyboardModel) {
    const promptTargets = forced.length ? result.filter(({ id }) => forced.some((scene) => scene.id === id)) : result;
    const promptBatches = forced.length ? promptTargets.map((scene) => [scene])
      : Array.from({ length: Math.ceil(promptTargets.length / batchSize) }, (_, index) => promptTargets.slice(index * batchSize, (index + 1) * batchSize));
    for (const batch of promptBatches) {
      signal.throwIfAborted();
      const schema = z.strictObject({ prompts: z.array(z.strictObject({ id: z.enum(batch.map(({ id }) => id) as [string, ...string[]]),
        imagePrompt: text.max(1500) })).length(batch.length) });
      const generated = await llm.generate(JSON.stringify({
        task: "Write one varied, detailed image generation prompt for each scene. Respect the project visual bible, video template and shot composition. Historical scenes are conceptual reconstructions only, never archival photography; add no unsupported detail or readable text.",
        videoTemplateInstructions: presentationInstructions,
        visualBible: config.visualBible,
        scenes: batch.map(({ id, visualDescription, heading, narration }) => ({ id, visualDescription, heading, narration,
          regeneration: config.scenes[id]?.generation ?? 0 })),
      }), signal, z.toJSONSchema(schema), { task: "imagePromptGeneration", maxOutputTokens: config.providers.maxOutputTokens,
        systemInstruction: "Return all prompts in one JSON response. Use exactly the given IDs." });
      for (const { id, imagePrompt } of schema.parse(generated.output).prompts) {
        const index = result.findIndex((scene) => scene.id === id);
        const previous=result[index]!;result[index] = { ...previous,...narrativePrompt(config,previous,index,imagePrompt) };
      }
    }
  }
  return result;
}
export type ShotPlan = ReturnType<typeof makeStoryboard>[number] & {
  audioStartMs?: number; audioEndMs?: number; spokenContent?: string; negativePrompt?: string;
};

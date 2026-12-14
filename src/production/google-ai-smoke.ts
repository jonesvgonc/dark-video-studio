import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { GoogleQuotaManager } from "./google-quota.ts";
import { inspectGoogleAiConfiguration } from "./google-ai-config.ts";
import { workspace } from "./io.ts";
import { createGeminiLlm } from "./phase2/gemini-llm.ts";
import { getConfig } from "./phase2/config.ts";
import { generateGeminiVoicePreview } from "./phase2/media.ts";

function usageTotals(manager: GoogleQuotaManager, model: string, operation: string) {
  const rows = manager.usage() as { model: string; operation: string; requests: number; estimatedTokens: number; actualTokens: number }[];
  const row = rows.find((entry) => entry.model === model && entry.operation === operation);
  return { requests: Number(row?.requests ?? 0), estimatedTokens: Number(row?.estimatedTokens ?? 0), actualTokens: Number(row?.actualTokens ?? 0) };
}

export async function runGoogleSmokeTest(projectId: string, environment = process.env) {
  const project = getConfig(projectId);
  const manager = new GoogleQuotaManager({ environment });
  try {
    const report = inspectGoogleAiConfiguration(environment, manager, project);
    if (!report.authorizedForRequests) throw new Error("Google smoke test is blocked by configuration: " + report.blockingIssues.join("; "));
    const { llm: textModel, tts: ttsModel } = report.selectedModels;
    if (!manager.limits[ttsModel] || (report.freeTierOnly && !manager.approvedModels.has(ttsModel))) {
      throw new Error(`Gemini TTS model ${ttsModel} needs a configured quota and explicit approval before the smoke test.`);
    }
    if (report.freeTierOnly && !manager.approvedModels.has(textModel)) {
      throw new Error(`Text model ${textModel} is not explicitly approved for the smoke test.`);
    }

    const nonce = randomUUID();
    const smokeConfig = structuredClone(project);
    smokeConfig.providers.llm = "gemini";
    smokeConfig.providers.llmFallbacks = [];
    smokeConfig.providers.googleTaskModels.topicAnalysis = textModel;
    const llm = createGeminiLlm({config: smokeConfig, environment});
    const signal = new AbortController().signal;
    const prompt = JSON.stringify({task: "Return the status field exactly as OK.", smokeRequestId: nonce});
    const schema = {type: "object", properties: {status: {type: "string", enum: ["OK"]}}, required: ["status"], additionalProperties: false};
    const beforeText = usageTotals(manager, textModel, "generateContent");
    const firstText = await llm.generate(prompt, signal, schema, {task: "topicAnalysis", temperature: 0, maxOutputTokens: 64});
    const secondText = await llm.generate(prompt, signal, schema, {task: "topicAnalysis", temperature: 0, maxOutputTokens: 64});
    if (JSON.stringify(firstText.output) !== JSON.stringify(secondText.output)) throw new Error("Cached text smoke response changed on replay");
    const afterText = usageTotals(manager, textModel, "generateContent");
    const textRequests = afterText.requests - beforeText.requests;

    const directory = join(workspace, ".studio", projectId, "phase2", "smoke");
    mkdirSync(directory, {recursive: true});
    const output = join(directory, "gemini-tts-smoke.wav");
    const voice = environment.GOOGLE_TTS_VOICE?.trim() || "Kore";
    const language = (environment.GOOGLE_TTS_LANGUAGE?.trim() || "pt-BR") === "en-US" ? "en-US" : "pt-BR";
    const text = language === "pt-BR"
      ? "Em 1944, milhares de brasileiros atravessaram o oceano para lutar em uma guerra que parecia distante. A Força Expedicionária Brasileira chegou à Itália em meio a montanhas, frio intenso e cidades marcadas pelos combates. Ao lado dos aliados, seus soldados enfrentaram uma campanha longa e difícil. Cartas, documentos e relatos ajudam hoje a compreender essa experiência e o legado que ela deixou no Brasil."
      : "In 1944, thousands of Brazilians crossed the ocean to fight in a war that once seemed far away. The Brazilian Expeditionary Force arrived in Italy among mountains, winter weather, and towns marked by battle. Alongside the Allies, its soldiers faced a long and difficult campaign. Letters, records, and personal accounts help us understand that experience and the legacy it left in Brazil.";
    const style = `Clear, natural documentary narration. Read only the supplied text; internal sample variation ${nonce.slice(0, 8)} is not spoken.`;
    const beforeTts = usageTotals(manager, ttsModel, "interactions.create");
    const firstAudio = await generateGeminiVoicePreview({text, model: ttsModel, voice, language, style, output, scopeId: projectId});
    const secondAudio = await generateGeminiVoicePreview({text, model: ttsModel, voice, language, style, output, scopeId: projectId});
    if (!secondAudio.cacheHit) throw new Error("TTS preview cache did not serve the repeated smoke request");
    const afterTts = usageTotals(manager, ttsModel, "interactions.create");
    const ttsRequests = afterTts.requests - beforeTts.requests;
    if (textRequests !== 1 || ttsRequests !== 1) {
      throw new Error(`Unexpected smoke request count: text=${textRequests}, TTS=${ttsRequests}; cached repeats must not call the API again.`);
    }
    return {
      projectId, authorizedByLocalConfiguration: true,
      billingStatusIndependentlyVerified: false,
      text: {model: textModel, response: firstText.output, usage: firstText.usage, requestsIncludingCacheReplay: textRequests,
        cacheReplayServed: true, usageDelta: {estimatedTokens: afterText.estimatedTokens - beforeText.estimatedTokens,
          actualTokens: afterText.actualTokens - beforeText.actualTokens}},
      tts: {model: ttsModel, voice, language, file: firstAudio.file, durationSeconds: firstAudio.durationSeconds,
        audioValidated: true, cacheReplayServed: secondAudio.cacheHit, requestsIncludingCacheReplay: ttsRequests,
        usageDelta: {estimatedTokens: afterTts.estimatedTokens - beforeTts.estimatedTokens,
          actualTokens: afterTts.actualTokens - beforeTts.actualTokens}},
      quotaTracking: `Usage is persisted in ${environment.GOOGLE_AI_QUOTA_DB?.trim()
        ? (isAbsolute(environment.GOOGLE_AI_QUOTA_DB.trim()) ? environment.GOOGLE_AI_QUOTA_DB.trim() : resolve(environment.GOOGLE_AI_QUOTA_DB.trim()))
        : join(workspace, ".studio", "google-quota.sqlite")}. Reconcile external Google-project usage separately.`,
    };
  } finally { manager.close(); }
}

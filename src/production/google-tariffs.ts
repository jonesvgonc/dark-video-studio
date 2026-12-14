/**
 * Dated Google Gemini Developer API standard list-price references.
 * These are not invoices and never authorize paid requests.
 * Update only from the official pricing page linked below.
 */
export const GOOGLE_PRICING_SOURCE = "https://ai.google.dev/gemini-api/docs/pricing";
export const GOOGLE_PRICING_REVIEWED_AT = "2026-12-11";
export const GOOGLE_PRICING_CURRENCY = "USD";

type Rate = { from: string; through?: string; inputMicrosPerMillion: number; outputMicrosPerMillion: number };
export type GoogleTariff = { model: string; tier: "standard"; inputUnit: "text-tokens"; outputUnit: "text-tokens" | "audio-tokens"; rates: Rate[] };

/** Rates use micro-USD per million modality tokens. Unsupported models stay unpriced. */
export const googleTariffs: GoogleTariff[] = [
  { model: "gemini-3.5-flash-lite", tier: "standard", inputUnit: "text-tokens", outputUnit: "text-tokens",
    rates: [{ from: "2026-12-11", inputMicrosPerMillion: 300_000, outputMicrosPerMillion: 2_500_000 }] },
  { model: "gemini-3.8-flash", tier: "standard", inputUnit: "text-tokens", outputUnit: "text-tokens", rates: [
    { from: "2026-12-11", through: "2026-12-31", inputMicrosPerMillion: 750_000, outputMicrosPerMillion: 3_750_000 },
    { from: "2027-01-01", inputMicrosPerMillion: 1_500_000, outputMicrosPerMillion: 7_500_000 },
  ] },
  { model: "gemini-3.8-flash-tts", tier: "standard", inputUnit: "text-tokens", outputUnit: "audio-tokens", rates: [
    { from: "2026-12-11", through: "2026-12-31", inputMicrosPerMillion: 500_000, outputMicrosPerMillion: 9_000_000 },
    { from: "2027-01-01", inputMicrosPerMillion: 1_000_000, outputMicrosPerMillion: 18_000_000 },
  ] },
  { model: "gemini-3.8-flash-lite-tts", tier: "standard", inputUnit: "text-tokens", outputUnit: "audio-tokens", rates: [
    { from: "2026-12-11", through: "2026-12-31", inputMicrosPerMillion: 500_000, outputMicrosPerMillion: 6_000_000 },
    { from: "2027-01-01", inputMicrosPerMillion: 1_000_000, outputMicrosPerMillion: 12_000_000 },
  ] },
];

export type GoogleTariffUsage = { model: string; operation: string; state: string; occurredAt: string;
  inputTokens: number | null; outputTokens: number | null };

export function estimateGoogleListPrice(usage: GoogleTariffUsage[]) {
  const groups = new Map<string, { model: string; operation: string; tariffStatus: "estimated" | "unsupported-model" | "missing-usage";
    tariffRateFrom?: string; requests: number; inputTokens: number; outputTokens: number; estimatedMicros: number }>();
  for (const item of usage) {
    const tariff = googleTariffs.find((entry) => entry.model === item.model);
    const date = item.occurredAt.slice(0, 10);
    const rate = tariff?.rates.find((entry) => date >= entry.from && (!entry.through || date <= entry.through));
    const status = !tariff ? "unsupported-model" : !rate || item.inputTokens === null || item.outputTokens === null
      ? "missing-usage" : "estimated";
    const key = `${item.model}\u0000${item.operation}\u0000${status}\u0000${rate?.from ?? ""}`;
    const row = groups.get(key) ?? { model: item.model, operation: item.operation, tariffStatus: status,
      ...(rate ? {tariffRateFrom: rate.from} : {}), requests: 0, inputTokens: 0, outputTokens: 0, estimatedMicros: 0 };
    row.requests++;
    if (status === "estimated" && rate) {
      row.inputTokens += item.inputTokens!;
      row.outputTokens += item.outputTokens!;
      row.estimatedMicros += Math.ceil((item.inputTokens! * rate.inputMicrosPerMillion +
        item.outputTokens! * rate.outputMicrosPerMillion) / 1_000_000);
    }
    groups.set(key, row);
  }
  return { methodology: "Standard-tier public list-price reference applied to successful API usage by request date and modality tokens.",
    source: GOOGLE_PRICING_SOURCE, reviewedAt: GOOGLE_PRICING_REVIEWED_AT, currency: GOOGLE_PRICING_CURRENCY,
    paidUsageAuthorized: false, billingAmount: false,
    limitations: ["Reference list-price estimates do not mean this Free Tier application request was billed.",
      "They do not account for project-specific contracts, discounts, credits, taxes, grounding, caching, or delayed invoice adjustments.",
      "Models without an exact tariff and requests without modality token counts are reported without an estimate.",
      "A model's Free Tier eligibility and any charges remain properties of the Google project, not this estimate."],
    rows: [...groups.values()] };
}

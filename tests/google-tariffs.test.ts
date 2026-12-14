import assert from "node:assert/strict";
import test from "node:test";
import { estimateGoogleListPrice, googleTariffs, GOOGLE_PRICING_SOURCE } from "../src/production/google-tariffs.ts";

test("Google list-price estimate uses exact standard tariffs and request-date rates", () => {
  const report = estimateGoogleListPrice([
    { model: "gemini-3.8-flash", operation: "generateContent", state: "Completed", occurredAt: "2026-12-11T10:00:00.000Z", inputTokens: 1_000_000, outputTokens: 1_000_000 },
    { model: "gemini-3.8-flash", operation: "generateContent", state: "Completed", occurredAt: "2027-01-01T00:00:00.000Z", inputTokens: 1_000_000, outputTokens: 1_000_000 },
    { model: "gemini-3.8-flash-tts", operation: "interactions.create", state: "Completed", occurredAt: "2026-12-11T10:00:00.000Z", inputTokens: 100, outputTokens: 2_500 },
  ]);
  assert.equal(report.source, GOOGLE_PRICING_SOURCE);
  assert.equal(report.paidUsageAuthorized, false);
  assert.equal(report.billingAmount, false);
  assert.deepEqual(report.rows.map((row) => row.estimatedMicros), [4_500_000, 9_000_000, 22_550]);
  assert.deepEqual(report.rows.slice(0, 2).map((row) => row.tariffRateFrom), ["2026-12-11", "2027-01-01"]);
  assert.equal(googleTariffs.length, 4);
});

test("unsupported model rates and missing modality usage are not guessed", () => {
  const report = estimateGoogleListPrice([
    { model: "gemini-4-hydrogen", operation: "generateContent", state: "Completed", occurredAt: "2026-12-11T10:00:00.000Z", inputTokens: 100, outputTokens: 200 },
    { model: "gemini-3.8-flash", operation: "generateContent", state: "Completed", occurredAt: "2026-12-11T10:00:00.000Z", inputTokens: null, outputTokens: 200 },
  ]);
  assert.deepEqual(report.rows.map((row) => row.tariffStatus), ["unsupported-model", "missing-usage"]);
  assert.deepEqual(report.rows.map((row) => row.estimatedMicros), [0, 0]);
});

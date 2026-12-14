export const customNarrationProcessingDefaults = {
  silenceThresholdDb:-45,minSilenceSeconds:.4,trimLeadingSilence:true,trimTrailingSilence:true,
  speechProtectionMarginMs:180,sentenceContinuationMs:150,sentenceBoundaryMs:300,paragraphBoundaryMs:500,
  topicTransitionMs:750,chapterTransitionMs:1000,maxAutomaticBoundaryPauseMs:900,reduceInternalSilence:false,
  internalSilenceReductionRatio:0,loudnessNormalization:false,targetLufs:-19,truePeakDb:-2,
} as const;

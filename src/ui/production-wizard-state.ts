/**
 * Inputs are collected before project identity and output validation. The wizard
 * must let the user advance through those input steps before requiring `ready`.
 */
export function canContinueProductionStep(step: number, ready: boolean): boolean {
  return ready || step < 2;
}

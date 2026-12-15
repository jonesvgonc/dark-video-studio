/** Local heuristic for likely personal context. It cannot verify that an account is true. */
export function hasPersonalExperience(text: string | undefined): boolean {
  const value = (text ?? "").trim();
  const words = value.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length < 12) return false;
  const firstPerson = /\b(eu|meu|minha|meus|minhas|comigo|nós|nosso|nossa|i|my|me|we|our|yo|mi|mis|nosotros|je|mon|ma|mes|nous)\b/iu.test(value);
  const context = /\b(quando|durante|depois|antes|trabalhei|fiz|criei|aprendi|aconteceu|enfrentei|percebi|construí|when|during|after|before|worked|built|learned|happened|struggled|created|cuando|trabajé|aprendí|creé|lors|quand|travaillé|appris)\b/iu.test(value);
  return firstPerson && context;
}

export function degreeText(degree: number | undefined): string {
  return degree === 0 ? 'DEFAULT' : String(degree ?? 1);
}

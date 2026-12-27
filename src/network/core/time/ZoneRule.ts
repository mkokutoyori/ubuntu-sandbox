export interface ZoneRule {
  offsetSecondsAt(atMs: number): number;
  abbreviationAt(atMs: number): string;
  isSummerAt(atMs: number): boolean;
}

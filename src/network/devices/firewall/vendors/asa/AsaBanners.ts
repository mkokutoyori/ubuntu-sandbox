export const ASA_BANNERS = ['asdm', 'exec', 'login', 'motd'] as const;
export type AsaBannerKind = typeof ASA_BANNERS[number];

const LONGEST_LINE = 235;
const MOST_WORDS = 31;

export class AsaBanners {
  private readonly texts = new Map<AsaBannerKind, string[]>();

  append(kind: AsaBannerKind, line: string): boolean {
    if (line.length > LONGEST_LINE || line.split(/\s+/).filter(Boolean).length > MOST_WORDS) return false;
    this.texts.set(kind, [...this.texts.get(kind) ?? [], line]);
    return true;
  }

  remove(kind: AsaBannerKind): boolean { return this.texts.delete(kind); }

  clear(): void { this.texts.clear(); }

  shown(kinds: readonly AsaBannerKind[], hostname: string, domain: string): string[] {
    return kinds.flatMap((kind) => this.texts.get(kind) ?? []).map((line) => line.replaceAll('$(hostname)', hostname).replaceAll('$(domain)', domain));
  }

  lines(): string[] { return ASA_BANNERS.flatMap((kind) => (this.texts.get(kind) ?? []).map((line) => `banner ${kind} ${line}`)); }
}

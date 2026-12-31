import type { FirewallRouting } from '../../../routing/FirewallRouting';

export type AsaListAction = 'permit' | 'deny';

export interface AsaListEntry { readonly action: AsaListAction; readonly text: string }

export interface AsaCommunityList {
  readonly kind: 'standard' | 'expanded';
  readonly named: boolean;
  readonly entries: readonly AsaListEntry[];
}

const LARGEST_STANDARD_NUMBER = 99;
const WELL_KNOWN: Readonly<Record<string, string>> = { internet: 'internet', 'local-as': 'local-as', 'no-advertise': 'no-advertise', 'no-export': 'no-export' };
const LARGEST_COMMUNITY = 4294967200;
const HALF = 65536;

export function communityTyped(word: string): string | undefined {
  const known = WELL_KNOWN[word.toLowerCase()];
  if (known !== undefined) return known;
  const pair = /^(\d{1,5}):(\d{1,5})$/.exec(word);
  if (pair !== null) return Number(pair[1]) < HALF && Number(pair[2]) < HALF ? `${Number(pair[1])}:${Number(pair[2])}` : undefined;
  const value = /^\d{1,10}$/.test(word) ? Number(word) : NaN;
  return value >= 1 && value <= LARGEST_COMMUNITY ? `${Math.floor(value / HALF)}:${value % HALF}` : undefined;
}

export function communityShown(community: string, newFormat: boolean): string {
  const [asn, value] = community.split(':').map(Number);
  return newFormat || Number.isNaN(asn) ? community : String(asn * HALF + value);
}

export const kindOfNumber = (name: string): AsaCommunityList['kind'] => (Number(name) <= LARGEST_STANDARD_NUMBER ? 'standard' : 'expanded');

const sameEntry = (left: AsaListEntry) => (right: AsaListEntry): boolean => left.action === right.action && left.text === right.text;

export class AsaBgpLists {
  readonly asPaths = new Map<string, readonly AsaListEntry[]>();
  readonly communities = new Map<string, AsaCommunityList>();
  newCommunityFormat = false;

  constructor(private readonly routing: () => FirewallRouting) {}

  addAsPath(name: string, entry: AsaListEntry): void {
    const held = this.asPaths.get(name) ?? [];
    if (!held.some(sameEntry(entry))) this.asPaths.set(name, [...held, entry]);
    this.install();
  }

  addCommunity(name: string, kind: AsaCommunityList['kind'], named: boolean, entry: AsaListEntry): boolean {
    const held = this.communities.get(name);
    if (held !== undefined && held.kind !== kind) return false;
    const entries = held?.entries ?? [];
    if (!entries.some(sameEntry(entry))) this.communities.set(name, { kind, named, entries: [...entries, entry] });
    this.install();
    return true;
  }

  removeAsPath(name: string, entry?: AsaListEntry): boolean {
    const held = this.asPaths.get(name);
    if (held === undefined || (entry !== undefined && !held.some(sameEntry(entry)))) return false;
    const kept = entry === undefined ? [] : held.filter((each) => !sameEntry(entry)(each));
    if (kept.length > 0) this.asPaths.set(name, kept);
    else {
      this.asPaths.delete(name);
      this.routing().removeAsPathList(name);
    }
    this.install();
    return true;
  }

  removeCommunity(name: string, entry?: AsaListEntry): boolean {
    const held = this.communities.get(name);
    if (held === undefined || (entry !== undefined && !held.entries.some(sameEntry(entry)))) return false;
    const kept = entry === undefined ? [] : held.entries.filter((each) => !sameEntry(entry)(each));
    if (kept.length > 0) this.communities.set(name, { ...held, entries: kept });
    else {
      this.communities.delete(name);
      this.routing().removeCommunityList(name);
    }
    this.install();
    return true;
  }

  clear(): void {
    for (const name of [...this.asPaths.keys()]) this.removeAsPath(name);
    for (const name of [...this.communities.keys()]) this.removeCommunity(name);
    this.newCommunityFormat = false;
  }

  private install(): void {
    for (const [name, entries] of this.asPaths) {
      this.routing().applyAsPathList({ name, rules: entries.map(({ action, text }, at) => ({ id: at, action, regexp: text })) });
    }
    for (const [name, { kind, entries }] of this.communities) {
      this.routing().applyCommunityList({
        name, kind, rules: entries.map(({ action, text }, at) => ({
          id: at, action, regexp: text, communities: kind === 'standard' ? text.split(' ').map((word) => communityTyped(word) ?? word) : [],
        })),
      });
    }
  }

  lines(): string[] {
    return [
      ...[...this.asPaths].flatMap(([name, entries]) => entries.map(({ action, text }) => `as-path access-list ${name} ${action} ${text}`)),
      ...[...this.communities].flatMap(([name, { kind, named, entries }]) => entries.map(({ action, text }) => `community-list ${named ? `${kind} ` : ''}${name} ${action} ${text}`)),
      ...(this.newCommunityFormat ? ['bgp-community new-format'] : []),
    ];
  }
}

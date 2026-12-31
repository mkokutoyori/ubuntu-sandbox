export type KeyAuthAlgo = 'md5' | 'sha-1' | 'sha-256' | 'hmac-sha-256';

export interface KeyLifetime {
  start: string;
  end: string;
  local?: boolean;
}

export interface KeyChainKey {
  id: number;
  cryptoAlgorithm?: string;
  keyString?: string;
  keyStringHidden?: 0 | 6 | 7;
  acceptLifetime?: KeyLifetime;
  sendLifetime?: KeyLifetime;
  sendId?: number;
  recvId?: number;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const KEY_CHAIN_EPOCH_MS = Date.UTC(1993, 0, 1);

export function parseKeyInstant(text: string): number | null {
  const [clock, first, second, year] = text.trim().split(/\s+/);
  const time = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(clock ?? '');
  if (!time || !first || !second || !year) return null;
  const monthFirst = MONTHS.indexOf(first.slice(0, 3).toLowerCase());
  const monthIndex = monthFirst >= 0 ? monthFirst : MONTHS.indexOf(second.slice(0, 3).toLowerCase());
  const day = Number(monthFirst >= 0 ? second : first);
  if (monthIndex < 0 || !Number.isInteger(day)) return null;
  return Date.UTC(Number(year), monthIndex, day, Number(time[1]), Number(time[2]), Number(time[3]));
}

export function formatKeyInstant(at: number): string {
  const date = new Date(at);
  const month = MONTHS[date.getUTCMonth()];
  return `${date.toISOString().slice(11, 19)} ${month[0].toUpperCase()}${month.slice(1)} ${date.getUTCDate()} ${date.getUTCFullYear()}`;
}

export function lifetimeBounds(lifetime: { start: string; end: string }): { from: number; until: number } | null {
  const from = parseKeyInstant(lifetime.start);
  if (from === null) return null;
  if (lifetime.end === 'infinite') return { from, until: Infinity };
  const duration = /^duration (\d+)$/.exec(lifetime.end);
  if (duration) return { from, until: from + Number(duration[1]) * 1000 };
  const until = parseKeyInstant(lifetime.end);
  return until === null ? null : { from, until };
}

export function lifetimeContains(lifetime: { start: string; end: string } | undefined, atMs: number): boolean {
  if (lifetime === undefined) return atMs >= KEY_CHAIN_EPOCH_MS;
  const bounds = lifetimeBounds(lifetime);
  return bounds !== null && atMs >= bounds.from && atMs < bounds.until;
}

export interface KeyChain {
  name: string;
  description?: string;
  keys: Map<number, KeyChainKey>;
}

export class KeyChainRepository {
  private readonly chains: Map<string, KeyChain> = new Map();

  ensureChain(name: string): KeyChain {
    let c = this.chains.get(name);
    if (!c) { c = { name, keys: new Map() }; this.chains.set(name, c); }
    return c;
  }

  getChain(name: string): KeyChain | undefined {
    return this.chains.get(name);
  }

  removeChain(name: string): boolean {
    return this.chains.delete(name);
  }

  ensureKey(chainName: string, id: number): KeyChainKey {
    const chain = this.ensureChain(chainName);
    let k = chain.keys.get(id);
    if (!k) { k = { id }; chain.keys.set(id, k); }
    return k;
  }

  private usableKeys(chainName: string): KeyChainKey[] {
    return [...(this.chains.get(chainName)?.keys.values() ?? [])]
      .filter((key) => key.keyString !== undefined)
      .sort((a, b) => a.id - b.id);
  }

  sendKey(chainName: string, atMs: number): KeyChainKey | undefined {
    const keys = this.usableKeys(chainName);
    const valid = keys.find((key) => lifetimeContains(key.sendLifetime, atMs));
    if (valid) return valid;
    const expiry = (key: KeyChainKey): number => (key.sendLifetime ? lifetimeBounds(key.sendLifetime)?.until ?? -Infinity : -Infinity);
    return keys.filter((key) => expiry(key) <= atMs).sort((a, b) => expiry(b) - expiry(a))[0];
  }

  acceptKey(chainName: string, keyId: number, atMs: number): KeyChainKey | undefined {
    const key = this.usableKeys(chainName).find((candidate) => candidate.id === keyId);
    if (!key) return undefined;
    if (lifetimeContains(key.acceptLifetime, atMs)) return key;
    const stillValid = this.usableKeys(chainName).some((candidate) => lifetimeContains(candidate.acceptLifetime, atMs));
    return stillValid ? undefined : key;
  }

  list(): readonly KeyChain[] {
    return [...this.chains.values()];
  }

  asRunningConfigLines(): string[] {
    const lines: string[] = [];
    for (const c of this.chains.values()) {
      lines.push(`key chain ${c.name}`);
      if (c.description) lines.push(` description ${c.description}`);
      for (const k of [...c.keys.values()].sort((a, b) => a.id - b.id)) {
        lines.push(` key ${k.id}`);
        if (k.cryptoAlgorithm) lines.push(`  cryptographic-algorithm ${k.cryptoAlgorithm}`);
        if (k.keyString !== undefined) {
          const prefix = k.keyStringHidden !== undefined ? `${k.keyStringHidden} ` : '';
          lines.push(`  key-string ${prefix}${k.keyString}`);
        }
        if (k.acceptLifetime) lines.push(`  accept-lifetime ${k.acceptLifetime.start} ${k.acceptLifetime.end}`);
        if (k.sendLifetime) lines.push(`  send-lifetime ${k.sendLifetime.start} ${k.sendLifetime.end}`);
        if (k.sendId !== undefined) lines.push(`  send-id ${k.sendId}`);
        if (k.recvId !== undefined) lines.push(`  recv-id ${k.recvId}`);
      }
    }
    return lines;
  }
}

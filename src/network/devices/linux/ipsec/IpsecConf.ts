import { identityFromString } from './StrongswanCredentials';

export interface IpsecConn {
  readonly name: string;
  readonly settings: ReadonlyMap<string, string>;
}

export interface IpsecConfFile {
  readonly setup: ReadonlyMap<string, string>;
  readonly conns: readonly IpsecConn[];
}

const DEFAULT_CONN = '%default';

function sectionHeader(line: string): { kind: 'config' | 'conn'; name: string } | null {
  const words = line.trim().split(/\s+/);
  if (words.length < 2) return null;
  if (words[0] === 'config' && words[1] === 'setup') return { kind: 'config', name: 'setup' };
  if (words[0] === 'conn') return { kind: 'conn', name: words[1] };
  return null;
}

export function parseIpsecConf(text: string): IpsecConfFile {
  const setup = new Map<string, string>();
  const sections = new Map<string, Map<string, string>>();
  const order: string[] = [];
  let current: Map<string, string> | null = null;

  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '');
    if (line.trim().length === 0) continue;

    const header = sectionHeader(line);
    if (header && !/^\s/.test(line)) {
      if (header.kind === 'config') { current = setup; continue; }
      let section = sections.get(header.name);
      if (!section) {
        section = new Map();
        sections.set(header.name, section);
        order.push(header.name);
      }
      current = section;
      continue;
    }

    if (!current) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    if (key.length > 0) current.set(key, value);
  }

  const defaults = sections.get(DEFAULT_CONN) ?? new Map<string, string>();
  const conns = order
    .filter(name => name !== DEFAULT_CONN)
    .map(name => {
      const merged = new Map(defaults);
      for (const [k, v] of sections.get(name) ?? []) merged.set(k, v);
      return { name, settings: merged };
    });

  return { setup, conns };
}

export interface IpsecSecret {
  readonly selectors: readonly string[];
  readonly kind: string;
  readonly secret: string;
}

export function parseIpsecSecrets(text: string): IpsecSecret[] {
  const out: IpsecSecret[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (line.length === 0) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const selectors = line.slice(0, colon).trim().split(/\s+/).filter(w => w.length > 0).map(identityFromString);
    const rest = line.slice(colon + 1).trim().split(/\s+/);
    const kind = (rest[0] ?? '').toUpperCase();
    const secret = rest.slice(1).join(' ').replace(/^"|"$/g, '');
    out.push({ selectors, kind, secret });
  }
  return out;
}

function ownerMatch(secret: IpsecSecret, identity: string): number {
  if (secret.selectors.includes(identity)) return 2;
  return secret.selectors.length === 0 || secret.selectors.includes('%any') ? 1 : 0;
}

export function secretFor(
  secrets: readonly IpsecSecret[], local: string, remote: string,
): string | null {
  let best: { readonly secret: string; readonly local: number; readonly remote: number } | null = null;
  for (const entry of secrets) {
    if (entry.kind !== 'PSK') continue;
    const candidate = { secret: entry.secret, local: ownerMatch(entry, local), remote: ownerMatch(entry, remote) };
    if (candidate.local === 0 && candidate.remote === 0) continue;
    const better = best === null || candidate.remote > best.remote
      || (candidate.remote === best.remote && candidate.local > best.local);
    if (better) best = candidate;
  }
  return best?.secret ?? null;
}

export type IkeVersionName = 'IKEv1' | 'IKEv2' | 'IKEv1/2';

export function ikeVersionOf(conn: IpsecConn): IkeVersionName {
  const value = (conn.settings.get('keyexchange') ?? 'ike').toLowerCase();
  if (value === 'ikev1') return 'IKEv1';
  if (value === 'ikev2') return 'IKEv2';
  return 'IKEv1/2';
}

export function isAggressive(conn: IpsecConn): boolean {
  return (conn.settings.get('aggressive') ?? 'no').toLowerCase() === 'yes';
}

export function hostOf(conn: IpsecConn, side: 'left' | 'right'): string {
  const value = conn.settings.get(side) ?? '%any';
  return value === '%defaultroute' ? '%any' : value;
}

export type AuthClass = 'any' | 'public key' | 'pre-shared key' | 'EAP' | 'XAuth';

export interface AuthRound {
  readonly method: string;
  readonly authClass: AuthClass;
  readonly identity: string | null;
  readonly xauthIdentity: string | null;
  readonly xauthBackend: string | null;
}

function classOfMethod(method: string): AuthClass {
  const value = method.toLowerCase();
  if (value === 'psk' || value === 'secret') return 'pre-shared key';
  if (value.startsWith('xauth')) return 'XAuth';
  if (value.startsWith('eap')) return 'EAP';
  if (value === 'any') return 'any';
  return 'public key';
}

function legacyMethods(conn: IpsecConn, side: 'left' | 'right'): [string | undefined, string | undefined] {
  const authby = conn.settings.get('authby')?.toLowerCase();
  if (authby === undefined) return [undefined, undefined];
  const xauthServer = (conn.settings.get('xauth') ?? 'client').toLowerCase() === 'server';
  const secondRound = (side === 'left') !== xauthServer ? 'xauth' : undefined;
  if (['rsa', 'rsasig', 'ecdsa', 'ecdsasig', 'pubkey'].includes(authby)) return ['pubkey', undefined];
  if (authby === 'secret' || authby === 'psk') return ['psk', undefined];
  if (authby === 'xauthrsasig') return ['pubkey', secondRound];
  if (authby === 'xauthpsk') return ['psk', secondRound];
  return [undefined, undefined];
}

export function authRoundsOf(conn: IpsecConn, side: 'left' | 'right'): AuthRound[] {
  const explicit = conn.settings.has('leftauth') || conn.settings.has('rightauth');
  const [legacyFirst, legacySecond] = explicit ? [undefined, undefined] : legacyMethods(conn, side);
  const first = conn.settings.get(`${side}auth`) ?? legacyFirst ?? 'pubkey';
  const second = conn.settings.get(`${side}auth2`) ?? legacySecond;
  const address = hostOf(conn, side);
  const idOf = (setting: string): string | null => {
    const typed = conn.settings.get(setting);
    return typed === undefined ? null : identityFromString(typed);
  };
  const declaredId = idOf(`${side}id`);
  const firstIdentity = declaredId ?? (address.startsWith('%') ? null : address);
  const local = side === 'left';
  const round = (method: string, identity: string | null): AuthRound => {
    const authClass = classOfMethod(method);
    const backend = /^xauth-(.+)$/i.exec(method)?.[1] ?? null;
    return {
      method, authClass, identity,
      xauthIdentity: authClass === 'XAuth' && local ? conn.settings.get('xauth_identity') ?? null : null,
      xauthBackend: backend,
    };
  };
  const rounds = [round(first, firstIdentity)];
  if (second !== undefined) {
    rounds.push(round(second, idOf(`${side}id2`) ?? (local ? declaredId : null)));
  }
  return rounds;
}

export function authClassOf(conn: IpsecConn, side: 'left' | 'right'): AuthClass {
  return authRoundsOf(conn, side)[0].authClass;
}

export function xauthSecretFor(
  secrets: readonly IpsecSecret[], user: string, server: string,
): string | null {
  for (const entry of secrets) {
    if (entry.kind !== 'XAUTH' && entry.kind !== 'EAP') continue;
    if (entry.selectors.length === 0) return entry.secret;
    const covers = (wanted: string) => entry.selectors.some(s => s === '%any' || s === wanted);
    if (covers(user) && (entry.selectors.length === 1 || covers(server))) return entry.secret;
  }
  return null;
}

const CHILD_SETTINGS: ReadonlySet<string> = new Set([
  'leftsubnet', 'rightsubnet', 'leftprotoport', 'rightprotoport', 'leftupdown', 'rightupdown', 'leftfirewall', 'rightfirewall',
  'lefthostaccess', 'righthostaccess', 'esp', 'ah', 'type', 'auto', 'also', 'lifetime', 'keylife', 'lifebytes', 'lifepackets',
  'marginbytes', 'marginpackets', 'closeaction', 'dpdaction', 'compress', 'mark', 'mark_in', 'mark_out', 'reqid', 'tfc', 'inactivity',
  'installpolicy', 'replay_window',
]);

export function sharesPeerConfig(one: IpsecConn, other: IpsecConn): boolean {
  if (one.name === other.name) return true;
  const own = (conn: IpsecConn): string => [...conn.settings].filter(([key]) => !CHILD_SETTINGS.has(key))
    .map(([key, value]) => `${key}=${value}`).sort().join('\n');
  return own(one) === own(other);
}

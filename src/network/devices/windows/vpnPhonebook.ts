import { uuidFromSeed } from '../host/hardware/HardwareIdentity';
import { parseDestinationPrefix, UNSPECIFIED_NEXT_HOP, type ParsedDestinationPrefix } from './netRoute';
import { WIN32_MESSAGES } from './Win32Messages';
import { ERROR_CANNOT_DELETE, ERROR_CANNOT_FIND_PHONEBOOK_ENTRY, rasErrorText } from './RasMessages';

export const VPN_TUNNEL_TYPES = ['Pptp', 'L2tp', 'Sstp', 'Ikev2', 'Automatic'] as const;
export const VPN_AUTHENTICATION_METHODS = ['Pap', 'Chap', 'MSChapv2', 'Eap', 'MachineCertificate'] as const;
export const VPN_ENCRYPTION_LEVELS = ['NoEncryption', 'Optional', 'Required', 'Maximum', 'Custom'] as const;

export type VpnTunnelType = typeof VPN_TUNNEL_TYPES[number];
export type VpnAuthenticationMethod = typeof VPN_AUTHENTICATION_METHODS[number];
export type VpnEncryptionLevel = typeof VPN_ENCRYPTION_LEVELS[number];
export type VpnConnectionStatus = 'Connected' | 'Disconnected';

const ERROR_ALREADY_EXISTS = 183;
const ERROR_INVALID_PARAMETER = 87;

export const PHONEBOOK_ENTRY_NOT_FOUND = rasErrorText(ERROR_CANNOT_FIND_PHONEBOOK_ENTRY);
export const CANNOT_DELETE_CONNECTED = rasErrorText(ERROR_CANNOT_DELETE);
export const ENTRY_ALREADY_EXISTS = WIN32_MESSAGES.get(ERROR_ALREADY_EXISTS) ?? '';
export const PARAMETER_IS_INCORRECT = WIN32_MESSAGES.get(ERROR_INVALID_PARAMETER) ?? '';
export const NO_DATA_ENCRYPTION_FOR_PAP_OR_CHAP = 'The currently selected encryption level requires EAP or MS-CHAPv2 logon security methods. '
  + 'Data encryption will not occur for Pap or Chap.';

const AUTHENTICATION_DISPLAY: Readonly<Record<VpnAuthenticationMethod, string>> = Object.freeze({
  Pap: 'Pap', Chap: 'Chap', MSChapv2: 'MsChapv2', Eap: 'Eap', MachineCertificate: 'MachineCertificate',
});

export const VPN_AUTHENTICATION_TRANSFORMS = ['MD596', 'SHA196', 'SHA256128', 'GCMAES128', 'GCMAES192', 'GCMAES256', 'None'] as const;
export const VPN_CIPHER_TRANSFORMS = ['DES', 'DES3', 'AES128', 'AES192', 'AES256', 'GCMAES128', 'GCMAES192', 'GCMAES256', 'None'] as const;
export const VPN_DH_GROUPS = ['None', 'Group1', 'Group2', 'Group14', 'ECP256', 'ECP384', 'Group24'] as const;
export const VPN_ENCRYPTION_METHODS = ['DES', 'DES3', 'AES128', 'AES192', 'AES256', 'GCMAES128', 'GCMAES256'] as const;
export const VPN_INTEGRITY_CHECK_METHODS = ['MD5', 'SHA1', 'SHA256', 'SHA384'] as const;
export const VPN_PFS_GROUPS = ['None', 'PFS1', 'PFS2', 'PFS2048', 'ECP256', 'ECP384', 'PFSMM', 'PFS24'] as const;

export interface VpnIpsecPolicy {
  readonly authenticationTransformConstants: typeof VPN_AUTHENTICATION_TRANSFORMS[number];
  readonly cipherTransformConstants: typeof VPN_CIPHER_TRANSFORMS[number];
  readonly dhGroup: typeof VPN_DH_GROUPS[number];
  readonly encryptionMethod: typeof VPN_ENCRYPTION_METHODS[number];
  readonly integrityCheckMethod: typeof VPN_INTEGRITY_CHECK_METHODS[number];
  readonly pfsGroup: typeof VPN_PFS_GROUPS[number];
}

export interface VpnConnectionRoute {
  readonly destination: ParsedDestinationPrefix;
  readonly routeMetric: number;
}

export interface VpnPhonebookEntry {
  readonly name: string;
  readonly serverAddress: string;
  readonly allUserConnection: boolean;
  readonly guid: string;
  readonly tunnelType: VpnTunnelType;
  readonly authenticationMethod: readonly VpnAuthenticationMethod[];
  readonly encryptionLevel: VpnEncryptionLevel;
  readonly l2tpPsk: string | null;
  readonly useWinlogonCredential: boolean;
  readonly eapConfigXml: string | null;
  readonly connectionStatus: VpnConnectionStatus;
  readonly rememberCredential: boolean;
  readonly splitTunneling: boolean;
  readonly dnsSuffix: string;
  readonly idleDisconnectSeconds: number;
  readonly routes: readonly VpnConnectionRoute[];
  readonly ipsecPolicy: VpnIpsecPolicy | null;
}

export interface VpnEntrySettings {
  readonly serverAddress?: string;
  readonly tunnelType?: VpnTunnelType;
  readonly authenticationMethod?: readonly VpnAuthenticationMethod[];
  readonly encryptionLevel?: VpnEncryptionLevel;
  readonly l2tpPsk?: string;
  readonly useWinlogonCredential?: boolean;
  readonly eapConfigXml?: string;
  readonly rememberCredential?: boolean;
  readonly splitTunneling?: boolean;
  readonly dnsSuffix?: string;
  readonly idleDisconnectSeconds?: number;
}

export interface PhonebookScope {
  readonly allUserConnection: boolean;
  readonly user: string;
}

export interface VpnPhonebookSnapshot {
  readonly user: string;
  readonly entry: VpnPhonebookEntry;
}

export type PhonebookOutcome<T> = { readonly ok: true; readonly value: T; readonly warning?: string } | { readonly ok: false; readonly error: string };

export function l2tpIPsecAuthOf(entry: VpnPhonebookEntry): string {
  if (entry.tunnelType !== 'L2tp' && entry.tunnelType !== 'Automatic') return '';
  return entry.l2tpPsk === null ? 'Certificate' : 'Psk';
}

export function authenticationDisplay(method: VpnAuthenticationMethod): string {
  return AUTHENTICATION_DISPLAY[method];
}

export function dataEncryptionWarning(entry: VpnPhonebookEntry): string | undefined {
  const clearTextLogon = entry.authenticationMethod.some(method => method === 'Pap' || method === 'Chap');
  return clearTextLogon && entry.encryptionLevel !== 'NoEncryption' ? NO_DATA_ENCRYPTION_FOR_PAP_OR_CHAP : undefined;
}

export function routeNextHop(route: VpnConnectionRoute): string {
  return UNSPECIFIED_NEXT_HOP[route.destination.family];
}

export class VpnPhonebook {
  private readonly global = new Map<string, VpnPhonebookEntry>();
  private readonly perUser = new Map<string, Map<string, VpnPhonebookEntry>>();
  private created = 0;

  constructor(private readonly machineSeed: string) {}

  snapshot(): readonly VpnPhonebookSnapshot[] {
    const saved = (user: string, entry: VpnPhonebookEntry): VpnPhonebookSnapshot => ({ user, entry: { ...entry, connectionStatus: 'Disconnected' } });
    return [
      ...[...this.global.values()].map(entry => saved('', entry)),
      ...[...this.perUser].flatMap(([user, book]) => [...book.values()].map(entry => saved(user, entry))),
    ];
  }

  restore(snapshots: readonly VpnPhonebookSnapshot[]): void {
    for (const { user, entry } of snapshots) {
      const routes = entry.routes.flatMap(route => {
        const destination = parseDestinationPrefix(route.destination.text);
        return destination === null ? [] : [{ destination, routeMetric: route.routeMetric }];
      });
      this.book({ allUserConnection: entry.allUserConnection, user }).set(entry.name.toLowerCase(), { ...entry, routes, connectionStatus: 'Disconnected' });
      this.created += 1;
    }
  }

  entries(scope: PhonebookScope): VpnPhonebookEntry[] {
    return [...this.book(scope).values()];
  }

  find(scope: PhonebookScope, name: string): VpnPhonebookEntry | undefined {
    return this.book(scope).get(name.toLowerCase());
  }

  add(scope: PhonebookScope, name: string, settings: VpnEntrySettings): PhonebookOutcome<VpnPhonebookEntry> {
    const book = this.book(scope);
    if (book.has(name.toLowerCase())) return { ok: false, error: ENTRY_ALREADY_EXISTS };
    this.created += 1;
    const authenticationMethod = settings.authenticationMethod ?? ['MSChapv2'];
    const entry: VpnPhonebookEntry = {
      name,
      serverAddress: settings.serverAddress ?? '',
      allUserConnection: scope.allUserConnection,
      guid: `{${uuidFromSeed(`vpn-phonebook:${this.machineSeed}:${this.created}:${name}`).toUpperCase()}}`,
      tunnelType: settings.tunnelType ?? 'Automatic',
      authenticationMethod,
      encryptionLevel: settings.encryptionLevel ?? 'Required',
      l2tpPsk: settings.l2tpPsk ?? null,
      useWinlogonCredential: settings.useWinlogonCredential ?? false,
      eapConfigXml: settings.eapConfigXml ?? (authenticationMethod.includes('Eap') ? '' : null),
      connectionStatus: 'Disconnected',
      rememberCredential: settings.rememberCredential ?? false,
      splitTunneling: settings.splitTunneling ?? false,
      dnsSuffix: settings.dnsSuffix ?? '',
      idleDisconnectSeconds: settings.idleDisconnectSeconds ?? 0,
      routes: [],
      ipsecPolicy: null,
    };
    book.set(name.toLowerCase(), entry);
    return { ok: true, value: entry, warning: dataEncryptionWarning(entry) };
  }

  update(scope: PhonebookScope, name: string, settings: VpnEntrySettings): PhonebookOutcome<VpnPhonebookEntry> {
    const current = this.find(scope, name);
    if (current === undefined) return { ok: false, error: PHONEBOOK_ENTRY_NOT_FOUND };
    const authenticationMethod = settings.authenticationMethod ?? current.authenticationMethod;
    const next: VpnPhonebookEntry = {
      ...current,
      serverAddress: settings.serverAddress ?? current.serverAddress,
      tunnelType: settings.tunnelType ?? current.tunnelType,
      authenticationMethod,
      encryptionLevel: settings.encryptionLevel ?? current.encryptionLevel,
      l2tpPsk: settings.l2tpPsk ?? current.l2tpPsk,
      useWinlogonCredential: settings.useWinlogonCredential ?? current.useWinlogonCredential,
      eapConfigXml: settings.eapConfigXml ?? (authenticationMethod.includes('Eap') ? current.eapConfigXml ?? '' : null),
      rememberCredential: settings.rememberCredential ?? current.rememberCredential,
      splitTunneling: settings.splitTunneling ?? current.splitTunneling,
      dnsSuffix: settings.dnsSuffix ?? current.dnsSuffix,
      idleDisconnectSeconds: settings.idleDisconnectSeconds ?? current.idleDisconnectSeconds,
    };
    this.book(scope).set(current.name.toLowerCase(), next);
    return { ok: true, value: next, warning: dataEncryptionWarning(next) };
  }

  remove(scope: PhonebookScope, name: string): PhonebookOutcome<VpnPhonebookEntry> {
    const current = this.find(scope, name);
    if (current === undefined) return { ok: false, error: PHONEBOOK_ENTRY_NOT_FOUND };
    if (current.connectionStatus === 'Connected') return { ok: false, error: CANNOT_DELETE_CONNECTED };
    this.book(scope).delete(current.name.toLowerCase());
    return { ok: true, value: current };
  }

  addRoute(scope: PhonebookScope, name: string, prefix: string, routeMetric = 1): PhonebookOutcome<VpnConnectionRoute> {
    const current = this.find(scope, name);
    if (current === undefined) return { ok: false, error: PHONEBOOK_ENTRY_NOT_FOUND };
    const destination = parseDestinationPrefix(prefix);
    if (destination === null) return { ok: false, error: PARAMETER_IS_INCORRECT };
    const route: VpnConnectionRoute = { destination, routeMetric };
    const routes = [...current.routes.filter(existing => existing.destination.text !== destination.text), route];
    this.book(scope).set(current.name.toLowerCase(), { ...current, routes });
    return { ok: true, value: route };
  }

  removeRoute(scope: PhonebookScope, name: string, prefix: string): PhonebookOutcome<VpnConnectionRoute> {
    const current = this.find(scope, name);
    if (current === undefined) return { ok: false, error: PHONEBOOK_ENTRY_NOT_FOUND };
    const destination = parseDestinationPrefix(prefix);
    const removed = destination === null ? undefined : current.routes.find(route => route.destination.text === destination.text);
    if (removed === undefined) return { ok: false, error: PARAMETER_IS_INCORRECT };
    this.book(scope).set(current.name.toLowerCase(), { ...current, routes: current.routes.filter(route => route !== removed) });
    return { ok: true, value: removed };
  }

  setIpsecPolicy(scope: PhonebookScope, name: string, policy: VpnIpsecPolicy | null): PhonebookOutcome<VpnPhonebookEntry> {
    return this.replace(scope, name, current => ({ ...current, ipsecPolicy: policy }));
  }

  setConnectionStatus(scope: PhonebookScope, name: string, status: VpnConnectionStatus): PhonebookOutcome<VpnPhonebookEntry> {
    return this.replace(scope, name, current => ({ ...current, connectionStatus: status }));
  }

  private replace(
    scope: PhonebookScope, name: string, change: (current: VpnPhonebookEntry) => VpnPhonebookEntry,
  ): PhonebookOutcome<VpnPhonebookEntry> {
    const current = this.find(scope, name);
    if (current === undefined) return { ok: false, error: PHONEBOOK_ENTRY_NOT_FOUND };
    const next = change(current);
    this.book(scope).set(current.name.toLowerCase(), next);
    return { ok: true, value: next };
  }

  private book(scope: PhonebookScope): Map<string, VpnPhonebookEntry> {
    if (scope.allUserConnection) return this.global;
    const key = scope.user.toLowerCase();
    let book = this.perUser.get(key);
    if (book === undefined) {
      book = new Map();
      this.perUser.set(key, book);
    }
    return book;
  }
}

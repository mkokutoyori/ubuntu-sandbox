import { simulationNowMs } from '@/network/core/SystemClock';

import { NetworkOsAccount } from '../../router/aaa/NetworkOsAccount';
import { NetworkOsCredentialStore } from '../../router/aaa/NetworkOsCredentialStore';
import type { IdentitySource } from './IdentityTable';
import type { LdapServerProfile } from './LdapAuthentication';
import { verifyTotp, base32Decode } from '@/crypto/mac';

export type LocalUserType = 'password' | 'radius' | 'tacacs+' | 'ldap';

export type RemoteServerKind = 'radius' | 'tacacs+' | 'ldap';

export interface LocalUser {
  readonly name: string;
  readonly type: LocalUserType;
  readonly server?: string;
  readonly enabled: boolean;
  readonly emailTo?: string;
  readonly twoFactor?: TwoFactorMethod;
  readonly fortitoken?: string;
}

export type TwoFactorMethod = 'fortitoken' | 'fortitoken-cloud' | 'email' | 'sms';

export interface FortiToken {
  readonly serial: string;
  readonly seed: string;
  readonly active: boolean;
}

export type SecondFactorChallenge =
  | { readonly kind: 'none' }
  | { readonly kind: 'token' }
  | { readonly kind: 'email'; readonly recipient: string; readonly code: string }
  | { readonly kind: 'undeliverable'; readonly reason: string };

const EMAIL_CODE_LIFETIME_MS = 60_000;

export type UserGroupType = 'firewall' | 'guest';

export interface GroupMatch {
  readonly id: string;
  readonly serverName: string;
  readonly groupName: string;
}

export interface UserGroup {
  readonly name: string;
  readonly numericId: number;
  readonly groupType: UserGroupType;
  readonly members: readonly string[];
  readonly matches: readonly GroupMatch[];
  readonly authTimeoutMin: number;
}

export interface RemoteServer {
  readonly name: string;
  readonly kind: RemoteServerKind;
  readonly address: string;
  readonly secret: string;
  readonly port?: number;
  readonly authType?: string;
  readonly secondaryAddress?: string;
  readonly secondarySecret?: string;
  readonly tertiaryAddress?: string;
  readonly tertiarySecret?: string;
  readonly ldap?: LdapServerProfile;
}

export interface RemoteIdentity {
  readonly server: string;
  readonly groups: readonly string[];
}

export interface UserDirectoryDeps {
  readonly credentials: NetworkOsCredentialStore;
  readonly now?: () => number;
}

function admitsRemotely(group: UserGroup, remote: RemoteIdentity): boolean {
  if (!group.members.includes(remote.server)) return false;
  const matches = group.matches.filter(match => match.serverName === remote.server);
  if (matches.length === 0) return true;
  const held = new Set(remote.groups.map(name => name.toLowerCase()));
  return matches.some(match => held.has(match.groupName.toLowerCase()));
}

export class UserDirectory {
  private readonly users = new Map<string, LocalUser>();
  private readonly groups = new Map<string, UserGroup>();
  private readonly servers = new Map<string, RemoteServer>();
  private readonly tokens = new Map<string, FortiToken>();
  private readonly emailCodes = new Map<string, { readonly code: string; readonly expiresAt: number }>();
  private readonly credentials: NetworkOsCredentialStore;
  private readonly now: () => number;
  private nextGroupId = 1;

  constructor(deps: UserDirectoryDeps) {
    this.credentials = deps.credentials;
    this.now = deps.now ?? (() => simulationNowMs());
  }

  setUser(user: LocalUser, password?: string): void {
    this.users.set(user.name, user);
    if (user.type !== 'password') return;

    const existing = this.credentials.get(user.name);
    const secret = password ?? existing?.secret ?? '';
    this.credentials.upsert(NetworkOsAccount.create({
      name: user.name,
      secret,
      privilege: 1,
      disabled: !user.enabled,
      now: this.now(),
    }));
  }

  getUser(name: string): LocalUser | undefined { return this.users.get(name); }
  removeUser(name: string): boolean {
    this.credentials.remove(name);
    return this.users.delete(name);
  }

  userNames(): readonly string[] { return Object.freeze([...this.users.keys()]); }

  setGroup(draft: Omit<UserGroup, 'numericId'>): UserGroup {
    const existing = this.groups.get(draft.name);
    const group: UserGroup = {
      ...draft,
      numericId: existing?.numericId ?? this.nextGroupId++,
    };
    this.groups.set(group.name, group);
    return group;
  }

  getGroup(name: string): UserGroup | undefined { return this.groups.get(name); }
  removeGroup(name: string): boolean { return this.groups.delete(name); }
  groupNames(): readonly string[] { return Object.freeze([...this.groups.keys()]); }

  setServer(server: RemoteServer): void { this.servers.set(server.name, server); }
  getServer(name: string): RemoteServer | undefined { return this.servers.get(name); }
  removeServer(name: string): boolean { return this.servers.delete(name); }
  serverNames(): readonly string[] { return Object.freeze([...this.servers.keys()]); }

  groupsOf(user: string, remote?: RemoteIdentity): readonly string[] {
    const out: string[] = [];
    for (const group of this.groups.values()) {
      if (group.members.includes(user) || (remote !== undefined && admitsRemotely(group, remote))) out.push(group.name);
    }
    return Object.freeze(out);
  }

  groupIdsOf(names: readonly string[]): readonly number[] {
    return Object.freeze(names
      .map(name => this.groups.get(name)?.numericId)
      .filter((id): id is number => id !== undefined));
  }

  groupServers(): readonly string[] {
    const members = new Set([...this.groups.values()].flatMap(group => group.members));
    return Object.freeze([...this.servers.keys()].filter(server => members.has(server)));
  }

  authenticationRouteOf(user: string): { source: IdentitySource; server?: string } | undefined {
    const declared = this.users.get(user);
    if (declared) {
      if (!declared.enabled) return undefined;
      if (declared.type === 'password') return { source: 'local' };
      return { source: declared.type, server: declared.server };
    }
    return undefined;
  }

  authenticateLocal(user: string, password: string, secondFactorCode?: string): boolean {
    const declared = this.users.get(user);
    if (!declared || !declared.enabled || declared.type !== 'password') return false;
    if (!this.credentials.authenticate(user, password)) return false;
    if (declared.twoFactor === undefined) return true;
    return secondFactorCode !== undefined && this.verifySecondFactor(user, secondFactorCode);
  }

  mschapSecretOf(user: string): string | undefined {
    const declared = this.users.get(user);
    if (declared === undefined || !declared.enabled || declared.type !== 'password') return undefined;
    return this.credentials.get(user)?.secret;
  }

  passwordMatches(user: string, password: string): boolean {
    const declared = this.users.get(user);
    return declared !== undefined && declared.enabled && declared.type === 'password' && this.credentials.authenticate(user, password);
  }

  setToken(token: FortiToken): void { this.tokens.set(token.serial, token); }
  removeToken(serial: string): boolean { return this.tokens.delete(serial); }
  getToken(serial: string): FortiToken | undefined { return this.tokens.get(serial); }

  requiresSecondFactor(user: string): boolean {
    return this.users.get(user)?.twoFactor !== undefined;
  }

  challengeFor(user: string): SecondFactorChallenge {
    const declared = this.users.get(user);
    if (declared?.twoFactor === undefined) return { kind: 'none' };
    if (declared.twoFactor === 'fortitoken') {
      const token = declared.fortitoken === undefined ? undefined : this.tokens.get(declared.fortitoken);
      return token?.active ? { kind: 'token' } : { kind: 'undeliverable', reason: 'no active FortiToken is assigned' };
    }
    if (declared.twoFactor === 'email') {
      if (declared.emailTo === undefined || declared.emailTo === '') return { kind: 'undeliverable', reason: 'no email-to address' };
      const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
      this.emailCodes.set(user, { code, expiresAt: this.now() + EMAIL_CODE_LIFETIME_MS });
      return { kind: 'email', recipient: declared.emailTo, code };
    }
    return { kind: 'undeliverable', reason: `${declared.twoFactor} delivery is not available` };
  }

  verifySecondFactor(user: string, code: string): boolean {
    const declared = this.users.get(user);
    if (declared?.twoFactor === 'fortitoken') {
      const token = declared.fortitoken === undefined ? undefined : this.tokens.get(declared.fortitoken);
      if (!token?.active) return false;
      try {
        return verifyTotp(base32Decode(token.seed), code, this.now());
      } catch {
        return false;
      }
    }
    if (declared?.twoFactor === 'email') {
      const pending = this.emailCodes.get(user);
      if (!pending || pending.expiresAt < this.now() || pending.code !== code) return false;
      this.emailCodes.delete(user);
      return true;
    }
    return false;
  }

  authTimeoutSecondsFor(groups: readonly string[], fallbackSec: number): number {
    const declared = groups
      .map(name => this.groups.get(name)?.authTimeoutMin ?? 0)
      .filter(minutes => minutes > 0);
    if (declared.length === 0) return fallbackSec;
    return Math.min(...declared) * 60;
  }
}

import { AUTHENTICATED_USERS_SID, EVERYONE_SID } from '../security/AccessToken';

let logonIdCounter = 0x10000;

export function nextLogonId(): string {
  logonIdCounter += 1;
  return `0x${logonIdCounter.toString(16)}`;
}

export const MACHINE_SID_PREFIX = 'S-1-5-21-3623811015-3361044348-30300820';

export const SYSTEM_SID = 'S-1-5-18';
export const SYSTEM_LOGON_ID = '0x3E7';

export const WELL_KNOWN_ACCOUNT_SIDS: Readonly<Record<string, string>> = {
  administrator: `${MACHINE_SID_PREFIX}-500`,
  guest: `${MACHINE_SID_PREFIX}-501`,
  defaultaccount: `${MACHINE_SID_PREFIX}-503`,
  system: SYSTEM_SID,
  'local service': 'S-1-5-19',
  'network service': 'S-1-5-20',
  'authenticated users': AUTHENTICATED_USERS_SID,
  everyone: EVERYONE_SID,
};

const WELL_KNOWN_DOMAINS: Record<string, string> = {
  system: 'NT AUTHORITY',
  'local service': 'NT AUTHORITY',
  'network service': 'NT AUTHORITY',
};

export interface AuditSubject {
  readonly sid: string;
  readonly name: string;
  readonly domain: string;
  readonly logonId: string;
}

export interface AuditDomainView {
  readonly netbios: string;
  accountSid(sam: string): string | undefined;
  accountDn?(sam: string): string | undefined;
}

export interface AuditIdentity {
  readonly machine: string;
  subjectOf(actor: string): AuditSubject;
  sidOf(account: string): string;
  domainOf(account: string): string;
  distinguishedNameOf(account: string): string;
  groupSidOf(group: string): { sid: string; domain: string };
  openSession(account: string, logonId: string): void;
}

const BUILTIN_GROUP_SIDS: Record<string, string> = {
  administrators: 'S-1-5-32-544',
  users: 'S-1-5-32-545',
  guests: 'S-1-5-32-546',
  'power users': 'S-1-5-32-547',
  'remote desktop users': 'S-1-5-32-555',
  'network configuration operators': 'S-1-5-32-556',
  'event log readers': 'S-1-5-32-573',
  'remote management users': 'S-1-5-32-580',
};

function leafOf(account: string): string {
  return account.slice(account.indexOf('\\') + 1);
}

export function createAuditIdentity(
  machine: string | (() => string),
  lookupSid: (account: string) => string | undefined = () => undefined,
  lookupGroupSid: (group: string) => string | undefined = () => undefined,
  domainView: () => AuditDomainView | null = () => null,
): AuditIdentity {
  const sessions = new Map<string, string>();
  const syntheticRids = new Map<string, number>();
  let nextSyntheticRid = 1000;
  const machineName = typeof machine === 'function' ? machine : () => machine;

  const sidOf = (account: string): string => {
    const leaf = leafOf(account).toLowerCase();
    const local = account.toLowerCase().startsWith(`${machineName().toLowerCase()}\\`);
    if (local) return WELL_KNOWN_ACCOUNT_SIDS[leaf] ?? lookupSid(leafOf(account)) ?? synthetic(leaf);
    return domainView()?.accountSid(leafOf(account)) ?? WELL_KNOWN_ACCOUNT_SIDS[leaf] ?? lookupSid(leafOf(account)) ?? synthetic(leaf);
  };
  const domainOf = (account: string): string => {
    if (account.includes('\\')) return account.slice(0, account.indexOf('\\'));
    const leaf = leafOf(account);
    const view = domainView();
    if (view !== null && view.accountSid(leaf) !== undefined) return view.netbios;
    return WELL_KNOWN_DOMAINS[leaf.toLowerCase()] ?? machineName();
  };
  const synthetic = (leaf: string): string => {
    let rid = syntheticRids.get(leaf);
    if (rid === undefined) {
      rid = nextSyntheticRid++;
      syntheticRids.set(leaf, rid);
    }
    return `${MACHINE_SID_PREFIX}-${rid}`;
  };

  return {
    get machine() { return machineName(); },
    sidOf,
    domainOf,
    subjectOf(actor) {
      const leaf = leafOf(actor);
      const key = leaf.toLowerCase();
      if (key === 'system') {
        return { sid: SYSTEM_SID, name: `${machineName()}$`, domain: domainView()?.netbios ?? 'WORKGROUP', logonId: SYSTEM_LOGON_ID };
      }
      const domain = domainOf(actor);
      let logonId = sessions.get(key);
      if (logonId === undefined) {
        logonId = nextLogonId();
        sessions.set(key, logonId);
      }
      return { sid: sidOf(actor), name: leaf, domain, logonId };
    },
    distinguishedNameOf(account) {
      return domainView()?.accountDn?.(leafOf(account)) ?? account;
    },
    groupSidOf(group) {
      const builtin = BUILTIN_GROUP_SIDS[group.toLowerCase()];
      if (builtin !== undefined) return { sid: builtin, domain: 'Builtin' };
      const view = domainView();
      const directorySid = view?.accountDn?.(group) === undefined ? undefined : view.accountSid(group);
      if (view !== null && directorySid !== undefined) return { sid: directorySid, domain: view.netbios };
      return { sid: lookupGroupSid(group) ?? synthetic(`group:${group.toLowerCase()}`), domain: machineName() };
    },
    openSession(account, logonId) {
      sessions.set(leafOf(account).toLowerCase(), logonId);
    },
  };
}

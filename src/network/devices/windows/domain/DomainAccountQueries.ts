import type { DirectoryStore } from '../server/ad/DirectoryStore';
import type { LdapFilter } from '../server/ad/ldap/LdapFilter';
import { formatDN, leafValue, parseDN } from '../server/ad/ldap/LdapDN';
import { accountExpiresDate, USER_ACCOUNT_CONTROL } from '../server/ad/adUser';
import { groupTypeParts } from '../server/ad/adGroup';
import { fromFileTime } from '../fileTime';

export interface DirectoryRecord {
  readonly dn: string;
  readonly attributes: ReadonlyArray<{ readonly type: string; readonly values: readonly string[] }>;
}

export interface DomainDirectory {
  readonly rootDn: string;
  readonly controllerName: string;
  search(base: string, scope: 'base' | 'sub', filter: LdapFilter, attributes: string[]): readonly DirectoryRecord[];
  close(): void;
}

export interface DomainUserDetails {
  readonly sam: string;
  readonly fullName: string;
  readonly comment: string;
  readonly userComment: string;
  readonly countryCode: number;
  readonly enabled: boolean;
  readonly lockedOut: boolean;
  readonly accountExpires: Date | null;
  readonly passwordLastSet: Date | null;
  readonly passwordExpires: Date | null;
  readonly minimumPasswordAgeDays: number;
  readonly passwordRequired: boolean;
  readonly mayChangePassword: boolean;
  readonly workstations: readonly string[];
  readonly scriptPath: string;
  readonly profilePath: string;
  readonly homeDirectory: string;
  readonly lastLogon: Date | null;
  readonly localGroups: readonly string[];
  readonly globalGroups: readonly string[];
}

export interface DomainGroupDetails {
  readonly sam: string;
  readonly comment: string;
  readonly members: readonly string[];
}

const USER_ATTRIBUTES = [
  'sAMAccountName', 'displayName', 'description', 'comment', 'countryCode', 'userAccountControl', 'accountExpires', 'pwdLastSet',
  'userWorkstations', 'scriptPath', 'profilePath', 'homeDirectory', 'lastLogon',
  'msDS-User-Account-Control-Computed', 'msDS-UserPasswordExpiryTimeComputed', 'msDS-ResultantPSO',
];

const DAY_IN_FILETIME = 864_000_000_000n;
const DOMAIN_USERS_RID = '-513';

const valuesOf = (record: DirectoryRecord | undefined, name: string): readonly string[] =>
  record?.attributes.find((a) => a.type.toLowerCase() === name.toLowerCase())?.values ?? [];

const valueOf = (record: DirectoryRecord | undefined, name: string): string => valuesOf(record, name)[0] ?? '';

const equal = (attr: string, value: string): LdapFilter => ({ kind: 'equalityMatch', attr, value });

const LIVE: LdapFilter = { kind: 'not', filter: equal('isDeleted', 'TRUE') };

const USERS: readonly LdapFilter[] = [equal('objectClass', 'user'), { kind: 'not', filter: equal('objectClass', 'computer') }, LIVE];

const GROUPS: readonly LdapFilter[] = [equal('objectClass', 'group'), LIVE];

const EVERYTHING: LdapFilter = { kind: 'present', attr: 'objectClass' };

const allOf = (...filters: LdapFilter[]): LdapFilter => ({ kind: 'and', filters });

export function domainUserFilter(sam: string): LdapFilter {
  return allOf(...USERS, equal('sAMAccountName', sam));
}

export function directoryOfController(store: DirectoryStore, controllerName: string): DomainDirectory {
  return {
    rootDn: store.getDomainDn(),
    controllerName,
    search: (base, scope, filter, attributes) => store.searchRecords(parseDN(base), scope, filter, attributes),
    close: () => {},
  };
}

export function listDomainUserNames(directory: DomainDirectory): string[] {
  return directory.search(directory.rootDn, 'sub', allOf(...USERS), ['sAMAccountName']).map((record) => valueOf(record, 'sAMAccountName'));
}

export function listDomainGroupNames(directory: DomainDirectory): string[] {
  return directory.search(directory.rootDn, 'sub', allOf(...GROUPS), ['sAMAccountName', 'groupType'])
    .filter((record) => scopeOf(record) !== 'DomainLocal')
    .map((record) => valueOf(record, 'sAMAccountName'));
}

export function readDomainGroup(directory: DomainDirectory, sam: string): DomainGroupDetails | null {
  const [group] = directory.search(directory.rootDn, 'sub', allOf(...GROUPS, equal('sAMAccountName', sam)), ['sAMAccountName', 'description', 'member']);
  if (group === undefined) return null;
  const members = valuesOf(group, 'member').map((dn) =>
    valueOf(directory.search(dn, 'base', EVERYTHING, ['sAMAccountName'])[0], 'sAMAccountName') || leafValue(parseDN(dn)));
  return { sam: valueOf(group, 'sAMAccountName'), comment: valueOf(group, 'description'), members };
}

export function readDomainUser(directory: DomainDirectory, sam: string): DomainUserDetails | null {
  const [user] = directory.search(directory.rootDn, 'sub', domainUserFilter(sam), USER_ATTRIBUTES);
  if (user === undefined) return null;
  const control = Number(valueOf(user, 'userAccountControl') || '0');
  const computed = Number(valueOf(user, 'msDS-User-Account-Control-Computed') || '0');
  const pwdLastSet = valueOf(user, 'pwdLastSet');
  const groups = groupsOf(directory, user.dn);
  const names = (local: boolean): string[] => groups.filter((g) => (scopeOf(g) === 'DomainLocal') === local).map((g) => valueOf(g, 'sAMAccountName'));
  return {
    sam: valueOf(user, 'sAMAccountName'),
    fullName: valueOf(user, 'displayName'),
    comment: valueOf(user, 'description'),
    userComment: valueOf(user, 'comment'),
    countryCode: Number(valueOf(user, 'countryCode') || '0'),
    enabled: (control & USER_ACCOUNT_CONTROL.ACCOUNTDISABLE) === 0,
    lockedOut: (computed & USER_ACCOUNT_CONTROL.LOCKOUT) !== 0,
    accountExpires: accountExpiresDate(valueOf(user, 'accountExpires')),
    passwordLastSet: pwdLastSet === '' || pwdLastSet === '0' ? null : new Date(pwdLastSet),
    passwordExpires: accountExpiresDate(valueOf(user, 'msDS-UserPasswordExpiryTimeComputed')),
    minimumPasswordAgeDays: minimumPasswordAgeOf(directory, valueOf(user, 'msDS-ResultantPSO')),
    passwordRequired: (control & USER_ACCOUNT_CONTROL.PASSWD_NOTREQD) === 0,
    mayChangePassword: (computed & USER_ACCOUNT_CONTROL.PASSWD_CANT_CHANGE) === 0,
    workstations: valueOf(user, 'userWorkstations').split(',').filter((name) => name !== ''),
    scriptPath: valueOf(user, 'scriptPath'),
    profilePath: valueOf(user, 'profilePath'),
    homeDirectory: valueOf(user, 'homeDirectory'),
    lastLogon: logonInstant(valueOf(user, 'lastLogon')),
    localGroups: names(true),
    globalGroups: names(false),
  };
}

export function logonInstant(raw: string): Date | null {
  return raw === '' || raw === '0' ? null : fromFileTime(BigInt(raw));
}

function scopeOf(group: DirectoryRecord): string {
  return groupTypeParts(Number(valueOf(group, 'groupType') || '0')).scope;
}

function groupsOf(directory: DomainDirectory, userDn: string): DirectoryRecord[] {
  const groups = directory.search(directory.rootDn, 'sub', allOf(...GROUPS, equal('member', formatDN(parseDN(userDn)))), ['sAMAccountName', 'groupType', 'objectSid']);
  const isPrimary = (group: DirectoryRecord): boolean => valueOf(group, 'objectSid').endsWith(DOMAIN_USERS_RID);
  return [...groups.filter(isPrimary), ...groups.filter((group) => !isPrimary(group))];
}

function minimumPasswordAgeOf(directory: DomainDirectory, resultantPso: string): number {
  const raw = resultantPso === ''
    ? valueOf(directory.search(directory.rootDn, 'base', EVERYTHING, ['minPwdAge'])[0], 'minPwdAge')
    : valueOf(directory.search(resultantPso, 'base', EVERYTHING, ['msDS-MinimumPasswordAge'])[0], 'msDS-MinimumPasswordAge');
  return Number(-BigInt(raw || '0') / DAY_IN_FILETIME);
}

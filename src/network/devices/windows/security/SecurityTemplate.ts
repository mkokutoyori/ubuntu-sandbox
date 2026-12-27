import { withoutByteOrderMark } from '@/network/core/ByteOrderMark';
import type { WindowsAccountsPolicyState } from './WindowsAccountsPolicy';

export interface BuiltinAccountState {
  readonly administratorName: string;
  readonly administratorEnabled: boolean;
  readonly guestName: string;
  readonly guestEnabled: boolean;
}

export interface SystemAccessChanges {
  readonly policy: Partial<WindowsAccountsPolicyState>;
  readonly administratorName?: string;
  readonly administratorEnabled?: boolean;
  readonly guestName?: string;
  readonly guestEnabled?: boolean;
}

export type SecurityTemplate = ReadonlyMap<string, ReadonlyMap<string, string>>;

const flag = (value: boolean): string => (value ? '1' : '0');
const quoted = (name: string): string => `"${name}"`;

export function renderSystemAccess(policy: Readonly<WindowsAccountsPolicyState>, accounts: BuiltinAccountState): string[] {
  const lockout = policy.lockoutThreshold > 0
    ? [`ResetLockoutCount = ${policy.lockoutWindowMinutes}`, `LockoutDuration = ${policy.lockoutDurationMinutes}`]
    : [];
  return [
    '[System Access]',
    `MinimumPasswordAge = ${policy.minPasswordAge}`,
    `MaximumPasswordAge = ${policy.maxPasswordAge}`,
    `MinimumPasswordLength = ${policy.minPasswordLength}`,
    `PasswordComplexity = ${flag(policy.passwordComplexity)}`,
    `PasswordHistorySize = ${policy.passwordHistoryLength}`,
    `LockoutBadCount = ${Math.max(policy.lockoutThreshold, 0)}`,
    ...lockout,
    `RequireLogonToChangePassword = ${flag(policy.requireLogonToChangePassword)}`,
    `ForceLogoffWhenHourExpire = ${flag(policy.forceLogoffMinutes >= 0)}`,
    `NewAdministratorName = ${quoted(accounts.administratorName)}`,
    `NewGuestName = ${quoted(accounts.guestName)}`,
    `ClearTextPassword = ${flag(policy.clearTextPassword)}`,
    `LSAAnonymousNameLookup = ${flag(policy.lsaAnonymousNameLookup)}`,
    `EnableAdminAccount = ${flag(accounts.administratorEnabled)}`,
    `EnableGuestAccount = ${flag(accounts.guestEnabled)}`,
  ];
}

export interface PrincipalNaming {
  localAccountNameOf(sid: string): string | undefined;
  resolveAccountSid(name: string): string | undefined;
}

const bySid = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function renderPrivilegeRights(entries: ReadonlyArray<readonly [string, readonly string[]]>, naming: PrincipalNaming): string[] {
  return [
    '[Privilege Rights]',
    ...entries.map(([right, holders]) => `${right} = ${[...holders].sort(bySid).map((sid) => naming.localAccountNameOf(sid) ?? `*${sid}`).join(',')}`),
  ];
}

export interface PrivilegeRightsChange {
  readonly right: string;
  readonly holders: readonly string[];
}

export function privilegeRightsChanges(template: SecurityTemplate, naming: PrincipalNaming, canonical: (name: string) => string | undefined): PrivilegeRightsChange[] {
  const section = template.get('privilege rights');
  if (section === undefined) return [];
  const changes: PrivilegeRightsChange[] = [];
  for (const [key, value] of section) {
    const right = canonical(key);
    if (right === undefined) continue;
    const holders = value.split(',').map((entry) => entry.trim().replace(/^"(.*)"$/, '$1')).filter((entry) => entry !== '')
      .map((entry) => (entry.startsWith('*') ? entry.slice(1).toUpperCase() : naming.resolveAccountSid(entry)))
      .filter((sid): sid is string => sid !== undefined);
    changes.push({ right, holders });
  }
  return changes;
}

const sectionLines = (template: SecurityTemplate): string[][] => [...template]
  .filter(([name]) => name !== 'unicode' && name !== 'version')
  .map(([name, entries]) => [`[${name}]`, ...[...entries].map(([key, value]) => `${key} = ${value}`)]);

export function renderStoredTemplate(template: SecurityTemplate): string {
  return renderTemplate(sectionLines(template));
}

export function appendTemplate(stored: SecurityTemplate, added: SecurityTemplate): SecurityTemplate {
  const merged = new Map([...stored].map(([name, entries]) => [name, new Map(entries)]));
  for (const [name, entries] of added) merged.set(name, new Map([...(merged.get(name) ?? []), ...entries]));
  return merged;
}

export function valuesNamedBy(named: SecurityTemplate, current: SecurityTemplate): SecurityTemplate {
  return new Map([...named].map(([name, entries]) => {
    const present = current.get(name) ?? new Map<string, string>();
    return [name, new Map([...entries.keys()].filter((key) => name === 'privilege rights' || present.has(key)).map((key) => [key, present.get(key) ?? '']))];
  }));
}

export function renderTemplate(sections: readonly string[][]): string {
  return [
    '[Unicode]',
    'Unicode=yes',
    ...sections.flat(),
    '[Version]',
    'signature="$CHICAGO$"',
    'Revision=1',
    '',
  ].join('\r\n');
}

export function parseTemplate(text: string): SecurityTemplate {
  const sections = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = withoutByteOrderMark(raw).trim();
    if (line === '' || line.startsWith(';')) continue;
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      current = new Map();
      sections.set(header[1].trim().toLowerCase(), current);
      continue;
    }
    const pair = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
    if (pair && current !== null) current.set(pair[1].trim().toLowerCase(), pair[2].trim());
  }
  return sections;
}

const integerOf = (value: string | undefined): number | undefined => (value !== undefined && /^-?\d+$/.test(value) ? Number.parseInt(value, 10) : undefined);
const booleanOf = (value: string | undefined): boolean | undefined => {
  const number = integerOf(value);
  return number === undefined ? undefined : number !== 0;
};
const nameOf = (value: string | undefined): string | undefined => (value === undefined ? undefined : value.replace(/^"(.*)"$/, '$1'));

export function systemAccessChanges(template: SecurityTemplate): SystemAccessChanges {
  const section = template.get('system access');
  if (section === undefined) return { policy: {} };
  const policy: Partial<WindowsAccountsPolicyState> = {};
  const set = <K extends keyof WindowsAccountsPolicyState>(key: K, value: WindowsAccountsPolicyState[K] | undefined): void => {
    if (value !== undefined) policy[key] = value;
  };
  set('minPasswordAge', integerOf(section.get('minimumpasswordage')));
  set('maxPasswordAge', integerOf(section.get('maximumpasswordage')));
  set('minPasswordLength', integerOf(section.get('minimumpasswordlength')));
  set('passwordComplexity', booleanOf(section.get('passwordcomplexity')));
  set('passwordHistoryLength', integerOf(section.get('passwordhistorysize')));
  set('lockoutThreshold', integerOf(section.get('lockoutbadcount')));
  set('lockoutWindowMinutes', integerOf(section.get('resetlockoutcount')));
  set('lockoutDurationMinutes', integerOf(section.get('lockoutduration')));
  set('requireLogonToChangePassword', booleanOf(section.get('requirelogontochangepassword')));
  const forceLogoff = booleanOf(section.get('forcelogoffwhenhourexpire'));
  if (forceLogoff !== undefined) policy.forceLogoffMinutes = forceLogoff ? 0 : -1;
  set('clearTextPassword', booleanOf(section.get('cleartextpassword')));
  set('lsaAnonymousNameLookup', booleanOf(section.get('lsaanonymousnamelookup')));
  return {
    policy,
    administratorName: nameOf(section.get('newadministratorname')),
    administratorEnabled: booleanOf(section.get('enableadminaccount')),
    guestName: nameOf(section.get('newguestname')),
    guestEnabled: booleanOf(section.get('enableguestaccount')),
  };
}

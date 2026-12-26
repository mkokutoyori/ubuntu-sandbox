import type { AccessToken } from '../security/AccessToken';
import type { GroupPolicySource } from './DomainTypes';

const DEFAULT_SLOW_LINK_KBPS = 500;
const SLOW_LINK_VALUE = 'GroupPolicyMinTransferRate';

export type GroupPolicyResultScope = 'both' | 'computer' | 'user';

export interface GroupPolicyResultFacts {
  readonly scope: GroupPolicyResultScope;
  readonly hostname: string;
  readonly user: string;
  readonly domainUser: boolean;
  readonly osConfiguration: string;
  readonly osVersion: string;
  readonly profilePath: string;
  readonly domainName: string;
  readonly fallbackController: string;
  readonly source: GroupPolicySource | null;
  readonly lastApplied: string;
  readonly linkKbps: number;
  readonly policyValues: Record<string, string | number> | null;
  readonly computerPolicies: readonly string[];
  readonly userPolicies: readonly string[];
  readonly computerToken: AccessToken | null;
  readonly userToken: AccessToken | null;
  readonly logonBanner: { title: string; text: string } | null;
  readonly startupScript: string | null;
}

function slowLinkThreshold(values: Record<string, string | number> | null): number {
  const configured = Object.entries(values ?? {}).find(([name]) => name.toLowerCase() === SLOW_LINK_VALUE.toLowerCase())?.[1];
  return configured === undefined ? DEFAULT_SLOW_LINK_KBPS : Number(configured);
}

function field(label: string, value: string): string {
  return `    ${`${label}:`.padEnd(36)}${value}`;
}

function origin(facts: GroupPolicyResultFacts, objectDn: string | null, inDomain: boolean): string[] {
  return [
    ...(objectDn === null ? [] : [`    ${objectDn}`]),
    `    Last time Group Policy was applied: ${facts.lastApplied}`,
    field('Group Policy was applied from', inDomain ? facts.source?.domainController ?? facts.fallbackController : 'N/A'),
    field('Group Policy slow link threshold', `${slowLinkThreshold(facts.policyValues)} kbps`),
    field('Domain Name', inDomain ? facts.domainName : facts.hostname),
    field('Domain Type', inDomain ? 'Windows 2008 or later' : '<Local Computer>'),
  ];
}

function appliedObjects(names: readonly string[]): string[] {
  return ['', '    Applied Group Policy Objects', '    -----------------------------', ...(names.length === 0 ? ['N/A'] : names).map((name) => `        ${name}`)];
}

function filteredObjects(emptyNames: readonly string[]): string[] {
  const title = 'The following GPOs were not applied because they were filtered out';
  return ['', `    ${title}`, `    ${'-'.repeat(title.length + 1)}`,
    ...['Local Group Policy', ...emptyNames].flatMap((name, index) => [...(index === 0 ? [] : ['']), `        ${name}`, '            Filtering:  Not Applied (Empty)'])];
}

const QUALIFIED_AUTHORITIES = /^(BUILTIN|NT AUTHORITY)\\/;
const UNQUALIFIED_GROUPS: ReadonlySet<string> = new Set(['NT AUTHORITY\\This Organization', 'NT AUTHORITY\\REMOTE INTERACTIVE LOGON']);
const SYSTEM_LABEL = 'System Mandatory Level';

function reportedGroupName(name: string): string {
  return QUALIFIED_AUTHORITIES.test(name) && !UNQUALIFIED_GROUPS.has(name) ? name : name.slice(name.lastIndexOf('\\') + 1);
}

function securityGroups(subject: 'computer' | 'user', token: AccessToken | null): string[] {
  if (token === null) return [];
  const title = `The ${subject} is a part of the following security groups`;
  const primaryAt = token.groups.findIndex((group) => group.type === 'Group');
  const ordered = primaryAt < 0 ? token.groups : [token.groups[primaryAt], ...token.groups.filter((_, index) => index !== primaryAt)];
  const label = subject === 'computer' ? SYSTEM_LABEL : token.label.name;
  return ['', `    ${title}`, `    ${'-'.repeat(title.length)}`,
    ...[...ordered.map((group) => group.name), label].map((name) => `        ${reportedGroupName(name)}`)];
}

function computerSettings(facts: GroupPolicyResultFacts): string[] {
  return [
    '', '', 'COMPUTER SETTINGS', '------------------',
    ...origin(facts, facts.source?.computerDn ?? null, true),
    ...appliedObjects(facts.computerPolicies),
    ...filteredObjects(facts.source?.emptyGpoNames ?? []),
    ...securityGroups('computer', facts.computerToken),
    ...(facts.logonBanner === null ? [] : ['', '    Legal Notice', '    ------------', `        Caption: ${facts.logonBanner.title}`, `        Text:    ${facts.logonBanner.text}`]),
    ...(facts.startupScript === null ? [] : ['', '    Startup Scripts', '    ---------------', `        ${facts.startupScript}`]),
  ];
}

function userSettings(facts: GroupPolicyResultFacts): string[] {
  return [
    '', '', 'USER SETTINGS', '--------------',
    ...origin(facts, facts.domainUser ? facts.source?.userDn ?? null : null, facts.domainUser),
    ...appliedObjects(facts.userPolicies),
    ...filteredObjects(facts.source?.emptyUserGpoNames ?? []),
    ...securityGroups('user', facts.userToken),
  ];
}

export function renderGroupPolicyResult(facts: GroupPolicyResultFacts): string {
  const withUser = facts.scope !== 'computer';
  const account = withUser ? `${facts.domainUser ? facts.domainName : facts.hostname}\\${facts.user}` : '';
  const title = `RSOP data for ${account} on ${facts.hostname} : Logging Mode`;
  return [
    'Microsoft (R) Windows (R) Operating System Group Policy Result tool v2.0',
    'Copyright (C) Microsoft Corp. 1981-2001',
    '',
    title,
    '-'.repeat(title.length + 1),
    '',
    `OS Configuration:            ${facts.osConfiguration}`,
    `OS Version:                  ${facts.osVersion}`,
    `Site Name:                   ${facts.source?.site ?? 'N/A'}`,
    `Roaming Profile:             ${withUser ? 'N/A' : ''}`,
    `Local Profile:               ${withUser ? facts.profilePath : ''}`,
    `Connected over a slow link?: ${facts.linkKbps < slowLinkThreshold(facts.policyValues) ? 'Yes' : 'No'}`,
    ...(facts.scope === 'user' ? [] : computerSettings(facts)),
    ...(withUser ? userSettings(facts) : []),
  ].join('\n');
}

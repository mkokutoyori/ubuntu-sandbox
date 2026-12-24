import { invalidArgumentError } from './WinSwitchGuard';
import type { WindowsUserManager } from './WindowsUserManager';
import type { DomainSession } from './domain/DomainTypes';
import { renderTable, type TableColumn, type TableStyle } from '../shells/cli/TextTable';
import { csvLine, renderListBlock } from './WinListFormat';
import type { AccessToken } from './security/AccessToken';

const WHOAMI_TABLE: TableStyle = { gap: 1, rule: true, ruleChar: '=' };

interface GroupRow { name: string; type: string; sid: string; attributes: string }

const GROUP_COLUMNS: Array<TableColumn<GroupRow>> = [
  { header: 'Group Name', value: (r) => r.name },
  { header: 'Type', value: (r) => r.type },
  { header: 'SID', value: (r) => r.sid },
  { header: 'Attributes', value: (r) => r.attributes },
];

interface PrivilegeRow { name: string; description: string; state: string }

const PRIVILEGE_COLUMNS: Array<TableColumn<PrivilegeRow>> = [
  { header: 'Privilege Name', value: (r) => r.name },
  { header: 'Description', value: (r) => r.description },
  { header: 'State', value: (r) => r.state },
];

export interface WhoamiContext {
  hostname: string;
  userManager: WindowsUserManager;
  /** Active domain logon (PRD-Windows-Server.md §5 P6) — when set (and its `sam` matches the current user), `whoami` reports `netbios\sam` and domain groups instead of the local `hostname\user` + local groups. */
  domainSession?: DomainSession | null;
  logonDomain?: string;
  token(): AccessToken | null;
}

function accountName(ctx: WhoamiContext, username: string, domain: DomainSession | null): string {
  const scope = domain ? domain.netbiosName : (ctx.logonDomain || ctx.hostname);
  return `${scope}\\${username}`;
}

function activeDomain(ctx: WhoamiContext, username: string): DomainSession | null {
  return ctx.domainSession && ctx.domainSession.sam.toLowerCase() === username.toLowerCase() ? ctx.domainSession : null;
}

type WhoamiSection = 'user' | 'groups' | 'priv';
type WhoamiFormat = 'table' | 'list' | 'csv';

const SECTION_ORDER: readonly WhoamiSection[] = ['user', 'groups', 'priv'];
const FORMATS: readonly WhoamiFormat[] = ['table', 'list', 'csv'];

interface WhoamiRequest { readonly sections: ReadonlySet<WhoamiSection>; readonly format: WhoamiFormat; readonly noHeader: boolean }

function parseWhoamiArgs(args: readonly string[]): WhoamiRequest | { readonly invalid: string } {
  const sections = new Set<WhoamiSection>();
  let format: WhoamiFormat | null = null;
  let noHeader = false;
  for (let at = 0; at < args.length; at++) {
    const token = args[at].toLowerCase();
    if (token === '/user') sections.add('user');
    else if (token === '/groups') sections.add('groups');
    else if (token === '/priv') sections.add('priv');
    else if (token === '/all') SECTION_ORDER.forEach((section) => sections.add(section));
    else if (token === '/nh') noHeader = true;
    else if (token === '/fo') {
      const value = args[at + 1]?.toLowerCase() as WhoamiFormat | undefined;
      if (value === undefined || !FORMATS.includes(value)) return { invalid: args[at + 1] ?? args[at] };
      format = value;
      at++;
    } else return { invalid: args[at] };
  }
  if (sections.size === 0) return { invalid: args.find((arg) => /^\/(fo|nh)$/i.test(arg)) ?? args[0] };
  if (noHeader && format === 'list') return { invalid: args.find((arg) => arg.toLowerCase() === '/nh')! };
  return { sections, format: format ?? 'table', noHeader };
}

export function cmdWhoami(ctx: WhoamiContext, args: string[]): string {
  const username = ctx.userManager.currentUser;
  const domain = activeDomain(ctx, username);
  if (args.length === 0) return accountName(ctx, username, domain);
  const request = parseWhoamiArgs(args);
  if ('invalid' in request) return invalidArgumentError('whoami', request.invalid);
  const rendered = SECTION_ORDER.filter((section) => request.sections.has(section)).map((section) => {
    if (section === 'user') return renderSection('USER INFORMATION', userRows(ctx, username, domain), USER_COLUMNS, request);
    if (section === 'groups') return renderSection('GROUP INFORMATION', groupRows(ctx, username, domain), GROUP_COLUMNS, request);
    return renderSection('PRIVILEGES INFORMATION', privilegeRows(ctx), PRIVILEGE_COLUMNS, request);
  });
  return rendered.join('\n\n');
}

function renderSection<R>(title: string, rows: readonly R[], columns: ReadonlyArray<TableColumn<R>>, request: WhoamiRequest): string {
  if (request.format === 'csv') {
    return [...(request.noHeader ? [] : [csvLine(columns.map((column) => column.header))]),
      ...rows.map((row) => csvLine(columns.map((column) => column.value(row))))].join('\n');
  }
  const body = request.format === 'list'
    ? rows.map((row) => renderListBlock(columns.map((column) => [column.header, column.value(row)] as const)).join('\n')).join('\n\n').split('\n')
    : renderTable(rows, columns, request.noHeader ? { ...WHOAMI_TABLE, header: false, rule: false } : WHOAMI_TABLE);
  return ['', title, '-'.repeat(title.length), '', ...body].join('\n');
}

interface UserRow { account: string; sid: string }

const USER_COLUMNS: Array<TableColumn<UserRow>> = [
  { header: 'User Name', value: (r) => r.account },
  { header: 'SID', value: (r) => r.sid },
];

function userRows(ctx: WhoamiContext, username: string, domain: DomainSession | null): UserRow[] {
  const sid = domain ? domainSid(domain.netbiosName) : (ctx.userManager.getUserSID(username) ?? 'S-1-5-21-0-0-0-0');
  return [{ account: accountName(ctx, username, domain), sid }];
}

/** A stable-looking (but not cryptographically real) domain SID, derived from the netbios name — good enough for display purposes, matching PRD §2.2's simplified-Kerberos scope. */
function domainSid(netbiosName: string): string {
  let hash = 0;
  for (const ch of netbiosName.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `S-1-5-21-${1000000 + (hash % 8999999)}-500`;
}

function groupRows(ctx: WhoamiContext, username: string, domain: DomainSession | null): GroupRow[] {
  const token = domain ? null : ctx.token();
  return token ? [token.label, ...token.groups] : domainGroupRows(ctx, username, domain);
}

function domainGroupRows(ctx: WhoamiContext, username: string, domain: DomainSession | null): GroupRow[] {
  const rows: GroupRow[] = [
    { name: 'Everyone', type: 'Well-known group', sid: 'S-1-1-0', attributes: 'Mandatory group, Enabled by default, Enabled group' },
  ];
  if (domain) {
    for (const group of domain.groups) {
      rows.push({
        name: `${domain.netbiosName}\\${group}`, type: 'Group',
        sid: domainSid(domain.netbiosName), attributes: 'Mandatory group, Enabled by default, Enabled group',
      });
    }
  } else {
    for (const group of ctx.userManager.getGroupsForUser(username)) {
      rows.push({ name: `BUILTIN\\${group.name}`, type: 'Alias', sid: group.sid, attributes: 'Mandatory group, Enabled by default, Enabled group' });
    }
  }
  const high = ctx.userManager.isCurrentUserAdmin();
  rows.unshift(high
    ? { name: 'Mandatory Label\\High Mandatory Level', type: 'Label', sid: 'S-1-16-12288', attributes: '' }
    : { name: 'Mandatory Label\\Medium Mandatory Level', type: 'Label', sid: 'S-1-16-8192', attributes: '' });
  return rows;
}

function privilegeRows(ctx: WhoamiContext): PrivilegeRow[] {
  return (ctx.token()?.privileges ?? []).map((p) => ({
    name: p.definition.name, description: p.definition.displayName, state: p.enabled ? 'Enabled' : 'Disabled',
  }));
}

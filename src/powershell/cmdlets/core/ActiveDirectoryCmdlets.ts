/**
 * ActiveDirectoryCmdlets — Install-ADDSForest and the AD DS management
 * cmdlets (PRD-Windows-Server.md §5 P5): New/Get/Set/Remove-ADUser,
 * New/Get-ADGroup, Add/Remove-ADGroupMember, Get-ADComputer,
 * New/Get-ADOrganizationalUnit.
 *
 * Provider: ctx.providers.ad (IAdProvider) — see `WindowsAdAdapter`.
 */

import { wildcardMatches } from '@/powershell/runtime/PSWildcard';
import { securityIdentifierOrNull } from '@/powershell/runtime/dotnetSecurityIdentifier';
import { boundBoolean } from '@/powershell/cmdlets/cimCommon';
import { AMBIGUOUS_PARAMETER_SET } from '../cimCommon';
import { machineDate, parseDateTime } from '@/powershell/runtime/dotnetDateTime';

import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { NON_INTERACTIVE_HOST, confirmationDue } from '../confirmation';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { UserStateChanges } from '@/network/devices/windows/server/ad/DirectoryStore';
import type {
  IAdProvider, AdUserInfo, AdGroupInfo, AdComputerInfo, AdDomainControllerInfo, AdReplicationLinkInfo, AdReplicationScope, AdOrgUnitInfo, AdSiteInfo, AdMemberLink,
  AdSubnetInfo, AdSiteLinkInfo,
  AdAttributeSchemaInfo, AdObjectClassSchemaInfo, AdForestInfo, AdTrustInfo,
  AdPasswordPolicyInfo, AdFineGrainedPasswordPolicyInfo, AdGenericObjectInfo,
  AdServiceAccountInfo,
} from '@/powershell/providers/PSProviders';
import { missingMandatoryMessage } from '@/powershell/runtime/semantics/ParameterBindingMessages';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { isTimeSpan, makeTimeSpan, parseTimeSpan } from '@/powershell/runtime/dotnetTimeSpan';
import { namedCredential } from './RemotingCmdlets';
import { securePasswordOf } from './SecurePassword';
import type { DirectoryAuditPort } from '@/network/devices/windows/DirectoryAuditPort';
import { type AdFunctionalLevel, adFunctionalLevelKeywords, parseAdFunctionalLevel } from '@/network/devices/windows/server/ad/adFunctionalLevels';
import { OU_PROPERTIES, OU_PROPERTY_PARAMETERS } from '@/network/devices/windows/server/ad/adOrganizationalUnit';
import { ACCOUNT_CONTROL_FLAGS, USER_FLAGS, USER_FLAG_PARAMETERS, USER_PROPERTIES, USER_PROPERTY_PARAMETERS, accountExpiresValue, passwordExpiryInstant, passwordHasExpired } from '@/network/devices/windows/server/ad/adUser';
import { OU_DEFAULT_PROPERTIES, USER_DEFAULT_PROPERTIES, GROUP_DEFAULT_PROPERTIES, COMPUTER_DEFAULT_PROPERTIES, adView, requestedProperties } from './adPropertySets';
import { rootDnOf } from '@/network/devices/windows/domain/DcHostnameDiscovery';
import { promotionRestartsComputer } from '@/network/devices/windows/server/ad/adPromotionPolicy';
import { directoryTargetOf } from './onDirectory';
import { LDAP_PORT, LDAPS_PORT } from '@/network/ldap/openldap/ldapUrl';
import { UNREACHABLE } from '@/powershell/providers/adRemoteDirectory';
import { guidFromText } from '@/network/devices/windows/server/ad/DirectoryStore';
import { GROUP_PROPERTIES, GROUP_PROPERTY_PARAMETERS, formatMemberTimeToLive, groupCategoryNames, groupScopeNames, parseGroupCategory, parseGroupScope } from '@/network/devices/windows/server/ad/adGroup';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';

function requireAd(ctx: CmdletContext, cmdletName: string): IAdProvider {
  if (!ctx.providers.ad) {
    throw new PSRuntimeError(commandNotFoundMessage(cmdletName));
  }
  return ctx.providers.ad;
}

function auditSinkFor(ctx: CmdletContext): DirectoryAuditPort | null {
  return ctx.providers.ad?.servedRemotely === true ? null : ctx.providers.directoryAudit ?? null;
}

function subjectUserOf(ctx: CmdletContext): string {
  const credential = namedCredential(ctx, 'credential');
  if (!credential) return ctx.providers.directoryAudit?.actor() ?? 'Administrator';
  const { username } = credential;
  return username.includes('\\') ? username.split('\\').pop()! : username;
}

function identityOf(ctx: CmdletContext): string {
  return psValueToString(ctx.named['identity'] ?? ctx.positional[0] ?? '');
}

/**
 * `-Identity` that also accepts a piped/variable-held AD object (e.g. `Get-
 * ADUserResultantPasswordPolicy -Identity $_` inside a `Get-ADUser | ForEach-
 * Object {...}` pipeline) instead of only a bare string — extracts
 * SamAccountName/DistinguishedName the same way `identityOrDnOf` does for
 * `Restore-ADObject`. A single-match `-Filter` result assigned to a
 * variable is still a 1-element array (this simulator's `Get-AD*` cmdlets
 * always return arrays from `-Filter`, unlike real PowerShell's pipeline
 * auto-unwrap), so that's unwrapped first too.
 */
function identityOrObjectOf(ctx: CmdletContext): string {
  let raw = ctx.named['identity'] ?? ctx.positional[0];
  if (Array.isArray(raw) && raw.length === 1) raw = raw[0];
  if (raw !== undefined && typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    const rec = raw as Record<string, PSValue>;
    if (rec.SamAccountName !== undefined) return psValueToString(rec.SamAccountName);
    if (rec.DistinguishedName !== undefined) return psValueToString(rec.DistinguishedName);
  }
  return psValueToString(raw ?? '');
}

function installDnsOf(ctx: CmdletContext): boolean {
  return ctx.named['installdns'] !== false;
}

function pathArg(ctx: CmdletContext, key: string): string | undefined {
  return ctx.named[key] !== undefined ? psValueToString(ctx.named[key]) : undefined;
}

function functionalLevelArg(
  ctx: CmdletContext, key: string, cmdlet: string, label: string,
): AdFunctionalLevel | null | 'invalid' {
  if (ctx.named[key] === undefined) return null;
  const level = parseAdFunctionalLevel(psValueToString(ctx.named[key]));
  if (!level) {
    ctx.emitError(`${cmdlet} : Cannot bind parameter '${label}'. Acceptable values are: ${adFunctionalLevelKeywords()}, Default.`);
    return 'invalid';
  }
  return level;
}

interface AdFilterClause { prop: string; op: string; value: string }
/** A `-Filter {A -eq X -and B -eq Y -and C -eq Z}` chain — real AD filter blocks routinely combine several conditions, not just one. */
interface AdFilterChain { first: AdFilterClause; rest: Array<{ connector: 'and' | 'or'; clause: AdFilterClause }> }

/**
 * Parses ONE `-Filter {...}` script block's single command into a chain of
 * comparison clauses. Because comparison/logical operator PARAMETER names
 * (`-eq`, `-and`, ...) are kept valueless by the parser (`PS_AMBIGUOUS_
 * OPERATOR_PARAMS`, for `Where-Object`'s bare chained-comparison syntax),
 * `A -eq X -and B -eq Y` parses as ONE command whose `name` is `A`, whose
 * `parameters` are `[eq, and, eq]`, and whose `arguments` are `[X, B, Y]` —
 * i.e. the first property comes from the command name, every subsequent
 * property is itself an argument value interleaved with the connector.
 */
function parseAdFilterChain(raw: PSValue): AdFilterChain | null {
  const block = raw as unknown as { type?: string; body?: { statements?: unknown[] } };
  if (!block || block.type !== 'ScriptBlock') return null;
  const stmt = block.body?.statements?.[0] as { pipeline?: { commands?: unknown[] } } | undefined;
  const cmd = stmt?.pipeline?.commands?.[0] as {
    name?: { name?: string };
    parameters?: Array<{ name?: string }>;
    arguments?: Array<{ value?: unknown; raw?: string }>;
  } | undefined;
  let prop = cmd?.name?.name;
  const parameters = cmd?.parameters ?? [];
  const args = cmd?.arguments ?? [];
  if (!prop || parameters.length === 0) return null;

  const argValue = (arg: { value?: unknown; raw?: string } | undefined): string =>
    arg ? (arg.value !== undefined && arg.value !== null ? String(arg.value) : (arg.raw ?? '')) : '';

  let argIdx = 0;
  let first: AdFilterClause | null = null;
  const rest: Array<{ connector: 'and' | 'or'; clause: AdFilterClause }> = [];
  let pendingConnector: 'and' | 'or' | null = null;

  for (const param of parameters) {
    const name = (param.name ?? '').toLowerCase();
    if (name === 'and' || name === 'or') {
      pendingConnector = name;
      prop = argValue(args[argIdx]);
      argIdx++;
      continue;
    }
    const value = argValue(args[argIdx]);
    argIdx++;
    if (!prop) return null;
    const clause: AdFilterClause = { prop, op: name, value };
    if (!first) first = clause;
    else if (pendingConnector) { rest.push({ connector: pendingConnector, clause }); pendingConnector = null; }
    else return null;
  }
  return first ? { first, rest } : null;
}

function compareAdValues(actual: string, expected: string): number {
  const a = Number(actual);
  const b = Number(expected);
  if (actual !== '' && expected !== '' && !Number.isNaN(a) && !Number.isNaN(b)) return a - b;
  return actual < expected ? -1 : actual > expected ? 1 : 0;
}

const AD_FILTER_OPERATORS = ['eq', 'ne', 'like', 'notlike', 'gt', 'ge', 'lt', 'le'];

function parseAdFilterString(text: string): AdFilterChain | null {
  const clause = /^\s*([A-Za-z][\w-]*)\s+-(\w+)\s+('(?:[^']|'')*'|"(?:[^"]|"")*"|\$\w+|[^\s'"]+)\s*/;
  const unquote = (token: string): string => {
    if (token.startsWith("'")) return token.slice(1, -1).replace(/''/g, "'");
    if (token.startsWith('"')) return token.slice(1, -1).replace(/""/g, '"');
    return token.startsWith('$') ? token.slice(1) : token;
  };
  let rest = text;
  let first: AdFilterClause | null = null;
  const chain: Array<{ connector: 'and' | 'or'; clause: AdFilterClause }> = [];
  let connector: 'and' | 'or' | null = null;
  while (rest.trim() !== '') {
    const m = clause.exec(rest);
    if (!m || !AD_FILTER_OPERATORS.includes(m[2].toLowerCase())) return null;
    const parsed: AdFilterClause = { prop: m[1], op: m[2].toLowerCase(), value: unquote(m[3]) };
    if (first === null) first = parsed;
    else if (connector !== null) chain.push({ connector, clause: parsed });
    else return null;
    rest = rest.slice(m[0].length);
    if (rest.trim() === '') break;
    const next = /^-(and|or)\s+/i.exec(rest);
    if (!next) return null;
    connector = next[1].toLowerCase() as 'and' | 'or';
    rest = rest.slice(next[0].length);
  }
  return first === null ? null : { first, rest: chain };
}

function evalAdFilterClause(record: Record<string, PSValue>, clause: AdFilterClause): boolean {
  const key = Object.keys(record).find(k => k.toLowerCase() === clause.prop.toLowerCase());
  if (key === undefined) return true;
  const actual = psValueToString(record[key]).toLowerCase();
  const expected = clause.value.toLowerCase();
  switch (clause.op) {
    case 'eq': return actual === expected;
    case 'ne': return actual !== expected;
    case 'like': return wildcardMatches(expected, actual);
    case 'notlike': return !wildcardMatches(expected, actual);
    case 'gt': return compareAdValues(actual, expected) > 0;
    case 'ge': return compareAdValues(actual, expected) >= 0;
    case 'lt': return compareAdValues(actual, expected) < 0;
    case 'le': return compareAdValues(actual, expected) <= 0;
    default: return true;
  }
}

function matchesAdFilterChain(record: Record<string, PSValue>, chain: AdFilterChain): boolean {
  let result = evalAdFilterClause(record, chain.first);
  for (const { connector, clause } of chain.rest) {
    const next = evalAdFilterClause(record, clause);
    result = connector === 'and' ? (result && next) : (result || next);
  }
  return result;
}

const SEARCH_SCOPES = ['base', 'onelevel', 'subtree'] as const;

function searchScopeOf(ctx: CmdletContext): (typeof SEARCH_SCOPES)[number] {
  const raw = ctx.named['searchscope'];
  return raw === undefined ? 'subtree' : psValueToString(raw).toLowerCase() as (typeof SEARCH_SCOPES)[number];
}

function rejectSearchScope(ctx: CmdletContext, cmdlet: string): boolean {
  const raw = ctx.named['searchscope'];
  if (raw === undefined || SEARCH_SCOPES.includes(searchScopeOf(ctx))) return false;
  ctx.emitError(`${cmdlet} : Cannot bind parameter 'SearchScope'. Cannot convert value "${psValueToString(raw)}" to type "Microsoft.ActiveDirectory.Management.ADSearchScope". Error: "Unable to match the identifier name ${psValueToString(raw)} to a valid enumerator name. Specify one of the following enumerator names and try again: Base, OneLevel, Subtree"`);
  return true;
}

function parentDnOf(dn: string): string {
  const comma = dn.indexOf(',');
  return comma < 0 ? '' : dn.slice(comma + 1);
}

function inSearchBase(ctx: CmdletContext, dn: string): boolean {
  if (ctx.named['searchbase'] === undefined) return true;
  const base = psValueToString(ctx.named['searchbase']).replace(/\s*,\s*/g, ',').toLowerCase();
  const own = dn.replace(/\s*,\s*/g, ',').toLowerCase();
  const scope = searchScopeOf(ctx);
  if (scope === 'base') return own === base;
  if (scope === 'onelevel') return parentDnOf(own) === base;
  return own === base || own.endsWith(`,${base}`);
}

function filterAdObjects<T extends Record<string, PSValue>>(items: T[], filterRaw: PSValue | undefined): T[] {
  if (filterRaw === undefined) return items;
  if (typeof filterRaw === 'string') {
    if (filterRaw.trim() === '*') return items;
    const parsed = parseAdFilterString(filterRaw);
    if (!parsed) throw new PSRuntimeError(`Error parsing query: '${filterRaw}'. The filter is not valid.`);
    return items.filter(item => matchesAdFilterChain(item, parsed));
  }
  if (typeof filterRaw !== 'object' || filterRaw === null) return items;
  const chain = parseAdFilterChain(filterRaw);
  if (!chain) return items;
  return items.filter(item => matchesAdFilterChain(item, chain));
}

function userToPSObject(u: AdUserInfo): Record<string, PSValue> {
  return {
    SamAccountName: u.sam, UserPrincipalName: u.upn, DistinguishedName: u.dn, SID: securityIdentifierOrNull(u.sid),
    Enabled: u.enabled, MemberOf: [...u.memberOfDns], Name: u.commonName || u.sam, ObjectGUID: u.guid,
    ObjectClass: 'user', Department: u.department, Title: u.title, EmailAddress: u.emailAddress,
    PasswordLastSet: (u.passwordLastSet ?? '') as unknown as PSValue,
    ServicePrincipalNames: [...u.servicePrincipalNames],
    ProfilePath: u.profilePath, HomeDirectory: u.homeDirectory, HomeDrive: u.homeDrive,
    AccountExpirationDate: (u.accountExpirationDate ?? '') as unknown as PSValue,
    CannotChangePassword: u.cannotChangePassword,
    ChangePasswordAtLogon: u.changePasswordAtLogon,
    LastLogonDate: (u.lastLogonDate ?? '') as unknown as PSValue,
    ...u.flags,
    ...u.properties,
    whenCreated: (u.properties.whenCreated ? new Date(u.properties.whenCreated) : '') as unknown as PSValue,
  };
}
function groupToPSObject(g: AdGroupInfo, links?: AdMemberLink[]): Record<string, PSValue> {
  const members = links === undefined ? g.members
    : links.map(l => l.ttlSeconds === undefined ? l.dn : formatMemberTimeToLive(l.ttlSeconds, l.dn));
  const obj: Record<string, PSValue> = {
    Name: g.name || g.sam, SamAccountName: g.sam, DistinguishedName: g.dn,
    SID: securityIdentifierOrNull(g.sid), GroupScope: g.scope, GroupCategory: g.category,
    Members: members.join(', '), ObjectClass: 'group',
  };
  for (const spec of GROUP_PROPERTIES) obj[spec.parameter] = g.properties[spec.parameter] ?? '';
  for (const [name, value] of Object.entries(g.properties)) {
    if (obj[name] === undefined) obj[name] = value;
  }
  return obj;
}

function groupAttributesFrom(ctx: CmdletContext): Record<string, string> {
  const attributes: Record<string, string> = {};
  const template = ctx.named['instance'];
  if (template !== null && typeof template === 'object' && !Array.isArray(template)) {
    const record = template as Record<string, PSValue>;
    for (const spec of GROUP_PROPERTIES) {
      const value = record[spec.parameter];
      if (value !== undefined && value !== null && psValueToString(value) !== '') {
        attributes[spec.ldap] = psValueToString(value);
      }
    }
  }
  for (const spec of GROUP_PROPERTIES) {
    const given = ctx.named[spec.parameter.toLowerCase()];
    if (given !== undefined) attributes[spec.ldap] = psValueToString(given);
  }
  const other = ctx.named['otherattributes'];
  if (other !== null && typeof other === 'object' && !Array.isArray(other)) {
    for (const [ldap, value] of Object.entries(other as Record<string, PSValue>)) {
      attributes[ldap] = psValueToString(value);
    }
  }
  return attributes;
}
/** The domain DNS suffix implied by a DN's trailing `DC=` components (e.g. `CN=PC01,OU=Postes,DC=mandeng,DC=lan` → `mandeng.lan`). */
function dnsSuffixFromDn(dn: string): string {
  return dn.split(',')
    .map(rdn => rdn.trim())
    .filter(rdn => rdn.toLowerCase().startsWith('dc='))
    .map(rdn => rdn.slice(3))
    .join('.');
}

function computerToPSObject(c: AdComputerInfo): Record<string, PSValue> {
  const suffix = dnsSuffixFromDn(c.dn);
  return {
    Name: c.name, SamAccountName: c.sam ?? `${c.name}$`, DistinguishedName: c.dn, Enabled: c.enabled, ObjectClass: 'computer',
    DNSHostName: suffix ? `${c.name}.${suffix}` : c.name,
    ServicePrincipalNames: [...c.servicePrincipalNames], SID: securityIdentifierOrNull(c.sid), ObjectGUID: c.guid ?? '',
    'mS-DS-CreatorSID': securityIdentifierOrNull(c.creatorSid),
    LastLogonDate: (c.lastLogonDate ?? '') as unknown as PSValue,
  };
}
function ouToPSObject(ou: AdOrgUnitInfo): Record<string, PSValue> {
  const obj: Record<string, PSValue> = {
    Name: ou.name, DistinguishedName: ou.dn, ObjectClass: 'organizationalUnit',
  };
  for (const spec of OU_PROPERTIES) obj[spec.parameter] = ou.properties[spec.parameter] ?? '';
  for (const [name, value] of Object.entries(ou.properties)) {
    if (obj[name] === undefined) obj[name] = value;
  }
  obj.LinkedGroupPolicyObjects = [...ou.gpLinks];
  obj.ProtectedFromAccidentalDeletion = ou.protectedFromAccidentalDeletion;
  return obj;
}

function ouAttributesFrom(ctx: CmdletContext): Record<string, string> {
  const attributes: Record<string, string> = {};
  const template = ctx.named['instance'];
  if (template !== null && typeof template === 'object' && !Array.isArray(template)) {
    const record = template as Record<string, PSValue>;
    for (const spec of OU_PROPERTIES) {
      const value = record[spec.parameter];
      if (value !== undefined && value !== null && psValueToString(value) !== '') {
        attributes[spec.ldap] = psValueToString(value);
      }
    }
  }
  for (const spec of OU_PROPERTIES) {
    const given = ctx.named[spec.parameter.toLowerCase()];
    if (given !== undefined) attributes[spec.ldap] = psValueToString(given);
  }
  const other = ctx.named['otherattributes'];
  if (other !== null && typeof other === 'object' && !Array.isArray(other)) {
    for (const [ldap, value] of Object.entries(other as Record<string, PSValue>)) {
      attributes[ldap] = psValueToString(value);
    }
  }
  return attributes;
}

const USER_BOOLEAN_PARAMETERS = [...USER_FLAG_PARAMETERS, 'ChangePasswordAtLogon', 'CannotChangePassword'];
const OU_BOOLEAN_PARAMETERS = ['ProtectedFromAccidentalDeletion'];

function restartAfterPromotion(ctx: CmdletContext): void {
  if (promotionRestartsComputer(ctx.named['norebootoncompletion'] === true)) ctx.providers.power?.request('restart');
}

// ── Install-ADDSForest ───────────────────────────────────────────────────────

export class InstallADDSForestCmdlet implements ICmdlet {
  readonly name = 'install-addsforest';
  readonly displayName = 'Install-ADDSForest';
  readonly aliases = [] as const;
  readonly parameters = ['DomainName', 'DomainNetbiosName', 'SafeModeAdministratorPassword', 'InstallDns',
    'DomainMode', 'ForestMode', 'DatabasePath', 'LogPath', 'SysvolPath', 'NoRebootOnCompletion', 'Force', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Install-ADDSForest');
    const domainName = psValueToString(ctx.named['domainname'] ?? ctx.positional[0] ?? '');
    if (!domainName) {
      ctx.emitError("Install-ADDSForest : Cannot process command because of one or more missing mandatory parameters: DomainName.");
      return null;
    }
    const password = securePasswordOf(ctx, 'safemodeadministratorpassword');
    if (!password) {
      ctx.emitError("Install-ADDSForest : Cannot process command because of one or more missing mandatory parameters: SafeModeAdministratorPassword.");
      return null;
    }
    const netbiosName = ctx.named['domainnetbiosname'] !== undefined ? psValueToString(ctx.named['domainnetbiosname']) : undefined;
    const forestMode = functionalLevelArg(ctx, 'forestmode', 'Install-ADDSForest', 'ForestMode');
    if (forestMode === 'invalid') return null;
    const domainMode = functionalLevelArg(ctx, 'domainmode', 'Install-ADDSForest', 'DomainMode');
    if (domainMode === 'invalid') return null;
    const res = ad.installForest(domainName, netbiosName, password, {
      installDns: installDnsOf(ctx),
      forestMode: forestMode ?? undefined,
      domainMode: domainMode ?? undefined,
      databasePath: pathArg(ctx, 'databasepath'),
      logPath: pathArg(ctx, 'logpath'),
      sysvolPath: pathArg(ctx, 'sysvolpath'),
      whatIf: ctx.named['whatif'] === true,
    });
    if (!res.ok) { ctx.emitError(res.message); return null; }
    if (res.message) { ctx.emit(res.message); return null; }
    restartAfterPromotion(ctx);
    return { Message: 'Success.', Context: 'DCPromo', RebootRequired: false, Status: 0 } as Record<string, PSValue>;
  }
}

// ── Install-ADDSDomainController (PRD-Windows-Server-Advanced.md §5 P5) ─────

export class InstallADDSDomainControllerCmdlet implements ICmdlet {
  readonly name = 'install-addsdomaincontroller';
  readonly displayName = 'Install-ADDSDomainController';
  readonly aliases = [] as const;
  readonly parameters = ['DomainName', 'DomainNetbiosName', 'Credential', 'Server', 'SafeModeAdministratorPassword', 'InstallDns', 'SiteName', 'CreateDnsDelegation', 'NoGlobalCatalog',
    'DatabasePath', 'LogPath', 'SysvolPath', 'NoRebootOnCompletion', 'Force', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Install-ADDSDomainController');
    const domainName = psValueToString(ctx.named['domainname'] ?? ctx.positional[0] ?? '');
    if (!domainName) {
      ctx.emitError('Install-ADDSDomainController : Cannot process command because of one or more missing mandatory parameters: DomainName.');
      return null;
    }
    const credential = namedCredential(ctx, 'credential');
    if (!credential) {
      ctx.emitError('Install-ADDSDomainController : Cannot process command because of one or more missing mandatory parameters: Credential.');
      return null;
    }
    const server = ctx.named['server'] !== undefined ? psValueToString(ctx.named['server']) : '';
    const password = securePasswordOf(ctx, 'safemodeadministratorpassword');
    if (!password) {
      ctx.emitError('Install-ADDSDomainController : Cannot process command because of one or more missing mandatory parameters: SafeModeAdministratorPassword.');
      return null;
    }
    const { username, password: credentialPassword } = credential;
    const netbiosName = ctx.named['domainnetbiosname'] !== undefined ? psValueToString(ctx.named['domainnetbiosname']) : undefined;
    const res = ad.installDomainController(domainName, netbiosName, server, username, credentialPassword, password, {
      installDns: installDnsOf(ctx), ...(ctx.named['sitename'] === undefined ? {} : { siteName: psValueToString(ctx.named['sitename']) }),
      ...(ctx.named['noglobalcatalog'] === true ? { globalCatalog: false } : {}),
    });
    if (!res.ok) { ctx.emitError(res.message); return null; }
    restartAfterPromotion(ctx);
    return { Message: 'Success.', Context: 'DCPromo', RebootRequired: false, Status: 0 } as Record<string, PSValue>;
  }
}

// ── Get-ADDomainController ───────────────────────────────────────────────────

export class GetADDomainControllerCmdlet implements ICmdlet {
  readonly name = 'get-addomaincontroller';
  readonly displayName = 'Get-ADDomainController';
  readonly aliases = [] as const;
  readonly parameters = ['Filter', 'Identity', 'Discover'] as const;

  execute(ctx: CmdletContext): PSValue {
    if (ctx.named['discover'] !== undefined) {
      const computer = ctx.providers.computer;
      const found = computer?.discoverDomainController();
      if (!found) { ctx.emitError('Get-ADDomainController : Cannot find any domain controller in the domain.'); return null; }
      return { HostName: found.hostName, Name: found.hostName.split('.')[0] } as Record<string, PSValue>;
    }
    const ad = requireAd(ctx, 'Get-ADDomainController');
    const controllers = ad.listDomainControllers();
    if (ctx.named['filter'] !== undefined) return filterAdObjects(controllers.map(dcToPSObject), ctx.named['filter']) as PSValue;
    const asked = identityOf(ctx);
    const wanted = (asked === '' ? ad.answeringDomainController() : asked).toLowerCase();
    const found = controllers.find((dc) => [dc.name, dc.hostName, dc.dn, dc.serverObjectDn, dc.ntdsSettingsObjectDn, dc.ipv4Address, dc.serverObjectGuid, dc.invocationId]
      .some((identifier) => identifier?.toLowerCase() === wanted));
    if (found !== undefined) return dcToPSObject(found);
    ctx.emitError(`Get-ADDomainController : Cannot find an object with identity: '${asked}' under: '${controllers[0]?.defaultPartition ?? ''}'.`);
    return null;
  }
}

/** `Remove-ADDomainController` — accepts `-Identity` or a `Get-ADDomainController` object piped in (its `.Name`/`.HostName`). */
export class RemoveADDomainControllerCmdlet implements ICmdlet {
  readonly name = 'remove-addomaincontroller';
  readonly displayName = 'Remove-ADDomainController';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Remove-ADDomainController');
    let identity = identityOf(ctx);
    if (!identity && ctx.pipeInput !== null && typeof ctx.pipeInput === 'object' && !Array.isArray(ctx.pipeInput)) {
      const piped = ctx.pipeInput as Record<string, PSValue>;
      identity = psValueToString(piped['Name'] ?? piped['HostName'] ?? '');
    }
    if (!identity) {
      ctx.emitError('Remove-ADDomainController : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    const res = ad.removeDomainController(identity);
    if (!res.ok) ctx.emitError(`Remove-ADDomainController : ${res.message}`);
    return null;
  }
}

/** The domain's DNS name from a `DC=...,DC=...` distinguished name suffix — e.g. `mandeng.lan` from `CN=DC01,OU=Domain Controllers,DC=mandeng,DC=lan`. */
function dnsNameFromDn(dn: string): string {
  return dn.split(',').filter(rdn => rdn.toUpperCase().startsWith('DC=')).map(rdn => rdn.slice(3)).join('.');
}

function dcToPSObject(c: AdDomainControllerInfo): Record<string, PSValue> {
  return {
    ComputerObjectDN: c.dn, DefaultPartition: c.defaultPartition, Domain: c.domain, Enabled: c.enabled, Forest: c.forest, HostName: c.hostName,
    InvocationId: c.invocationId, IPv4Address: c.ipv4Address ?? null, IPv6Address: null, IsGlobalCatalog: c.isGlobalCatalog, IsReadOnly: false,
    LdapPort: LDAP_PORT, Name: c.name, NTDSSettingsObjectDN: c.ntdsSettingsObjectDn, OperatingSystem: c.operatingSystem,
    OperatingSystemHotfix: null, OperatingSystemServicePack: null, OperatingSystemVersion: c.operatingSystemVersion,
    OperationMasterRoles: [...c.operationMasterRoles], Partitions: [...c.partitions], ServerObjectDN: c.serverObjectDn,
    ServerObjectGuid: c.serverObjectGuid, Site: c.site ?? null, SslPort: LDAPS_PORT,
  };
}

// ── New/Get/Set/Remove-ADUser ────────────────────────────────────────────────

function stringListArg(ctx: CmdletContext, key: string): string[] | undefined {
  const raw = ctx.named[key];
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) return raw.map(psValueToString).filter(v => v !== '');
  const text = psValueToString(raw);
  return text === '' ? [] : [text];
}

function userAttributesFrom(ctx: CmdletContext): Record<string, string> {
  const attributes: Record<string, string> = {};
  const template = ctx.named['instance'];
  if (template !== null && typeof template === 'object' && !Array.isArray(template)) {
    const record = template as Record<string, PSValue>;
    for (const spec of USER_PROPERTIES) {
      const value = record[spec.parameter];
      if (value !== undefined && value !== null && psValueToString(value) !== '') {
        attributes[spec.ldap] = psValueToString(value);
      }
    }
  }
  for (const spec of USER_PROPERTIES) {
    const given = ctx.named[spec.parameter.toLowerCase()];
    if (given !== undefined) attributes[spec.ldap] = psValueToString(given);
  }
  const other = ctx.named['otherattributes'];
  if (other !== null && typeof other === 'object' && !Array.isArray(other)) {
    for (const [ldap, value] of Object.entries(other as Record<string, PSValue>)) {
      attributes[ldap] = psValueToString(value);
    }
  }
  return attributes;
}

function userFlagsFrom(ctx: CmdletContext): Record<string, boolean> {
  const flags: Record<string, boolean> = {};
  for (const spec of USER_FLAGS) {
    const given = boundBoolean(ctx.named[spec.parameter.toLowerCase()]);
    if (given !== undefined) flags[spec.parameter] = given;
  }
  return flags;
}

export class NewADUserCmdlet implements ICmdlet {
  readonly name = 'new-aduser';
  readonly pipelineByPropertyName = true as const;
  readonly displayName = 'New-ADUser';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'SamAccountName', 'AccountPassword', 'Path', 'Instance', 'OtherAttributes',
    'AccountExpirationDate', 'ChangePasswordAtLogon', 'CannotChangePassword', 'ServicePrincipalNames',
    'PassThru', 'Credential', 'WhatIf', 'Confirm',
    ...USER_PROPERTY_PARAMETERS, ...USER_FLAG_PARAMETERS] as const;
  readonly booleanParameters = USER_BOOLEAN_PARAMETERS;
  readonly parameterValues = { Path: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADUser');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    const sam = psValueToString(ctx.named['samaccountname'] ?? '') || name;
    if (!sam) {
      ctx.emitError('New-ADUser : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "New" on target "CN=${name || sam}".`);
      return null;
    }
    const attributes = userAttributesFrom(ctx);
    const flags = userFlagsFrom(ctx);
    const expiry = ctx.named['accountexpirationdate'] !== undefined
      ? accountExpiresValue(dateTimeIn(ctx, 'accountexpirationdate'))
      : undefined;
    const res = ad.newUser(sam, {
      password: securePasswordOf(ctx, 'accountpassword') ?? '',
      fullName: attributes['displayName'] ?? (name || undefined),
      commonName: name || undefined,
      path: ctx.named['path'] !== undefined ? psValueToString(ctx.named['path']) : undefined,
      enabled: boundBoolean(ctx.named['enabled']) ?? false,
      attributes, flags,
      spns: stringListArg(ctx, 'serviceprincipalnames'),
      accountExpires: expiry,
      changePasswordAtLogon: boundBoolean(ctx.named['changepasswordatlogon']) ?? false,
      cannotChangePassword: boundBoolean(ctx.named['cannotchangepassword']) ?? false,
    });
    if (!res.ok) { ctx.emitError(`New-ADUser : ${res.message}`); return null; }
    auditSinkFor(ctx)?.accountCreated(sam, subjectUserOf(ctx));
    if (ctx.named['passthru'] !== true) return null;
    const u = ad.getUser(sam);
    return u ? userToPSObject(u) : null;
  }
}

function userWithAccountState(ad: ReturnType<typeof requireAd>, now: Date, u: AdUserInfo): Record<string, PSValue> {
  const obj = userToPSObject(u);
  const effective = ad.getResultantPasswordPolicy(u.sam) ?? ad.getDefaultDomainPasswordPolicy();
  const neverExpires = u.passwordNeverExpires || effective.maxPasswordAgeDays === 0;
  const lockout = ad.lockoutState(u.sam);
  obj.LockedOut = lockout.lockedOut;
  obj.BadLogonCount = lockout.badLogonCount;
  obj.AccountLockoutTime = (lockout.lockoutTime ?? '') as unknown as PSValue;
  obj.LastBadPasswordAttempt = (lockout.lastBadPasswordAt ?? '') as unknown as PSValue;
  obj.PasswordNeverExpires = neverExpires;
  const expiry = passwordExpiryInstant(u.passwordLastSet, neverExpires, effective.maxPasswordAgeDays);
  obj.PasswordExpired = passwordHasExpired({ changeAtLogon: u.changePasswordAtLogon, neverExpires, expiry }, now);
  return obj;
}

export class GetADUserCmdlet implements ICmdlet {
  readonly name = 'get-aduser';
  readonly displayName = 'Get-ADUser';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter', 'Properties', 'SearchBase', 'SearchScope'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADUser');
    if (rejectSearchScope(ctx, 'Get-ADUser')) return null;
    const now = machineDate(ctx.providers);
    const vue = adView(ctx, USER_DEFAULT_PROPERTIES);
    const withPasswordFields = (u: AdUserInfo): Record<string, PSValue> => userWithAccountState(ad, now, u);
    if (ctx.named['filter'] !== undefined) {
      const scoped = ad.listUsers().filter(u => inSearchBase(ctx, u.dn));
      return (filterAdObjects(scoped.map(withPasswordFields), ctx.named['filter']) as Record<string, PSValue>[]).map(vue) as PSValue;
    }
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Get-ADUser : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const u = ad.getUser(identity);
    if (!u) { ctx.emitError(`Get-ADUser : Cannot find an object with identity: '${identity}'.`); return null; }
    return vue(withPasswordFields(u));
  }
}

/** Pulls a named property (any casing) out of a `-Add`/`-Remove @{...}` hashtable argument. */
function hashtableProp(ctx: CmdletContext, argKey: string, propName: string): string[] | undefined {
  const raw = ctx.named[argKey];
  if (raw === undefined || typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const h = raw as Record<string, PSValue>;
  const key = Object.keys(h).find(k => k.toLowerCase() === propName.toLowerCase());
  if (key === undefined) return undefined;
  const v = h[key];
  return (Array.isArray(v) ? v : [v]).map(psValueToString);
}

const SET_USER_DEDICATED: ReadonlySet<string> = new Set(['DisplayName', 'Department', 'Title', 'ProfilePath', 'HomeDirectory', 'HomeDrive']);

export class SetADUserCmdlet implements ICmdlet {
  readonly name = 'set-aduser';
  readonly displayName = 'Set-ADUser';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Enabled', 'DisplayName', 'AccountPassword', 'Department', 'Title', 'Add', 'Remove', 'Credential', 'PassThru', 'ProfilePath', 'HomeDirectory', 'HomeDrive', 'SamAccountName',
    'AccountExpirationDate', 'ChangePasswordAtLogon', 'CannotChangePassword',
    ...USER_PROPERTY_PARAMETERS.filter(parameter => !SET_USER_DEDICATED.has(parameter)), ...USER_FLAG_PARAMETERS.filter(parameter => parameter !== 'Enabled')] as const;
  readonly booleanParameters = USER_BOOLEAN_PARAMETERS;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADUser');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Set-ADUser : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const opts: { enabled?: boolean; fullName?: string; password?: string; department?: string; title?: string; addSpns?: string[]; removeSpns?: string[]; profilePath?: string; homeDirectory?: string; homeDrive?: string; samAccountName?: string } & UserStateChanges = {};
    const attributes = userAttributesFrom(ctx);
    if (Object.keys(attributes).length > 0) opts.attributes = attributes;
    const { Enabled: _enabled, ...flags } = userFlagsFrom(ctx);
    if (Object.keys(flags).length > 0) opts.flags = flags;
    if (ctx.named['accountexpirationdate'] !== undefined) opts.accountExpires = accountExpiresValue(dateTimeIn(ctx, 'accountexpirationdate'));
    if (ctx.named['changepasswordatlogon'] !== undefined) opts.changePasswordAtLogon = boundBoolean(ctx.named['changepasswordatlogon']);
    if (ctx.named['cannotchangepassword'] !== undefined) opts.cannotChangePassword = boundBoolean(ctx.named['cannotchangepassword']);
    if (ctx.named['enabled'] !== undefined) opts.enabled = ctx.named['enabled'] === true;
    if (ctx.named['displayname'] !== undefined) opts.fullName = psValueToString(ctx.named['displayname']);
    if (ctx.named['department'] !== undefined) opts.department = psValueToString(ctx.named['department']);
    if (ctx.named['title'] !== undefined) opts.title = psValueToString(ctx.named['title']);
    if (ctx.named['profilepath'] !== undefined) opts.profilePath = psValueToString(ctx.named['profilepath']);
    if (ctx.named['homedirectory'] !== undefined) opts.homeDirectory = psValueToString(ctx.named['homedirectory']);
    if (ctx.named['homedrive'] !== undefined) opts.homeDrive = psValueToString(ctx.named['homedrive']);
    if (ctx.named['samaccountname'] !== undefined) opts.samAccountName = psValueToString(ctx.named['samaccountname']);
    const password = securePasswordOf(ctx, 'accountpassword');
    if (password !== undefined) opts.password = password;
    const addSpns = hashtableProp(ctx, 'add', 'ServicePrincipalNames');
    if (addSpns) opts.addSpns = addSpns;
    const removeSpns = hashtableProp(ctx, 'remove', 'ServicePrincipalNames');
    if (removeSpns) opts.removeSpns = removeSpns;

    const res = ad.setUser(identity, opts);
    if (!res.ok) { ctx.emitError(`Set-ADUser : ${res.message}`); return null; }

    const audit = auditSinkFor(ctx);
    const subject = subjectUserOf(ctx);
    if (opts.enabled === true) audit?.accountEnabled(identity, subject);
    else if (opts.enabled === false) audit?.accountDisabled(identity, subject);
    if (opts.password !== undefined) audit?.passwordReset(identity, subject);
    if (opts.samAccountName !== undefined && opts.samAccountName.toLowerCase() !== identity.toLowerCase()) audit?.accountRenamed(identity, opts.samAccountName, subject);
    if (opts.attributes || opts.flags || opts.accountExpires !== undefined || opts.fullName !== undefined || opts.department !== undefined || opts.title !== undefined || opts.addSpns || opts.removeSpns
      || opts.profilePath !== undefined || opts.homeDirectory !== undefined || opts.homeDrive !== undefined) {
      audit?.accountChanged(identity, subject);
    }
    return writtenUser(ctx, ad, opts.samAccountName ?? identity);
  }
}

export class RemoveADUserCmdlet implements ICmdlet {
  readonly name = 'remove-aduser';
  readonly displayName = 'Remove-ADUser';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Remove-ADUser');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Remove-ADUser : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const res = ad.removeUser(identity);
    if (!res.ok) { ctx.emitError(`Remove-ADUser : ${res.message}`); return null; }
    auditSinkFor(ctx)?.accountDeleted(identity, subjectUserOf(ctx));
    return null;
  }
}

export class DisableADAccountCmdlet implements ICmdlet {
  readonly name = 'disable-adaccount';
  readonly displayName = 'Disable-ADAccount';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Credential', 'PassThru'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Disable-ADAccount');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Disable-ADAccount : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const res = ad.setUser(identity, { enabled: false });
    if (!res.ok) { ctx.emitError(`Disable-ADAccount : ${res.message}`); return null; }
    auditSinkFor(ctx)?.accountDisabled(identity, subjectUserOf(ctx));
    return writtenUser(ctx, ad, identity);
  }
}

export class EnableADAccountCmdlet implements ICmdlet {
  readonly name = 'enable-adaccount';
  readonly displayName = 'Enable-ADAccount';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Credential', 'PassThru'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Enable-ADAccount');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Enable-ADAccount : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const res = ad.setUser(identity, { enabled: true });
    if (!res.ok) { ctx.emitError(`Enable-ADAccount : ${res.message}`); return null; }
    auditSinkFor(ctx)?.accountEnabled(identity, subjectUserOf(ctx));
    return writtenUser(ctx, ad, identity);
  }
}

function previewed(ctx: CmdletContext, operation: string, identity: string): boolean {
  if (ctx.named['whatif'] === true) ctx.emit(`What if: Performing the operation "${operation}" on target "${identity}".`);
  return ctx.named['whatif'] === true;
}

function passedThrough(ctx: CmdletContext, read: () => Record<string, PSValue> | null): PSValue {
  return ctx.named['passthru'] === true ? read() : null;
}

function writtenUser(ctx: CmdletContext, ad: IAdProvider, identity: string): PSValue {
  return passedThrough(ctx, () => {
    const user = ad.getUser(identity);
    return user ? userToPSObject(user) : null;
  });
}

function identitiesOf(ctx: CmdletContext): string[] {
  const raw = ctx.named['identity'] ?? ctx.positional[0];
  const items = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return items.map(item => {
    if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, PSValue>;
      if (rec.SamAccountName !== undefined) return psValueToString(rec.SamAccountName);
      if (rec.DistinguishedName !== undefined) return psValueToString(rec.DistinguishedName);
    }
    return psValueToString(item);
  }).filter(identity => identity !== '');
}

export class UnlockADAccountCmdlet implements ICmdlet {
  readonly name = 'unlock-adaccount';
  readonly displayName = 'Unlock-ADAccount';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'Credential', 'Server', 'AuthType', 'Partition', 'PassThru', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Unlock-ADAccount');
    const identities = identitiesOf(ctx);
    if (identities.length === 0) {
      ctx.emitError('Unlock-ADAccount : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    for (const identity of identities) {
      if (ctx.named['whatif'] === true) {
        ctx.emit(`What if: Performing the operation "Set" on target "${identity}".`);
        continue;
      }
      const res = ad.unlockAccount(identity);
      if (!res.ok) { ctx.emitError(`Unlock-ADAccount : ${res.message}`); continue; }
      auditSinkFor(ctx)?.accountUnlocked(identity, subjectUserOf(ctx));
      const unlocked = writtenUser(ctx, ad, identity);
      if (unlocked !== null) ctx.emit(unlocked);
    }
    return null;
  }
}

function writeAccountExpiration(ctx: CmdletContext, cmdlet: string, expiry: Date | null): PSValue {
  const ad = requireAd(ctx, cmdlet);
  const identities = identitiesOf(ctx);
  if (identities.length === 0) {
    ctx.emitError(`${cmdlet}: Cannot process command because of one or more missing mandatory parameters: Identity.`);
    return null;
  }
  const written: PSValue[] = [];
  for (const identity of identities) {
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "Set" on target "${identity}".`);
      continue;
    }
    const res = ad.setAccountExpiration(cmdlet, identity, accountExpiresValue(expiry));
    if (!res.ok) { ctx.emitError(`${cmdlet}: ${res.message}`); continue; }
    const user = ctx.named['passthru'] === true ? ad.getUser(identity) : null;
    if (user) written.push(userToPSObject(user) as PSValue);
  }
  return written.length === 0 ? null : written;
}

export class SetADAccountExpirationCmdlet implements ICmdlet {
  readonly name = 'set-adaccountexpiration';
  readonly displayName = 'Set-ADAccountExpiration';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'DateTime', 'TimeSpan', 'PassThru', 'Credential', 'Server', 'AuthType', 'Partition', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const positional = ctx.positional[ctx.named['identity'] === undefined ? 1 : 0];
    if (ctx.named['datetime'] === undefined && positional !== undefined) ctx.named['datetime'] = positional;
    const days = timeSpanIn(ctx, 'timespan', DAY_MS);
    if ((ctx.named['datetime'] === undefined) === (days === undefined)) {
      ctx.emitError(`${this.displayName}: ${AMBIGUOUS_PARAMETER_SET}`);
      return null;
    }
    const expiry = days === undefined ? dateTimeIn(ctx, 'datetime') : new Date(machineDate(ctx.providers).getTime() + days * DAY_MS);
    return writeAccountExpiration(ctx, this.displayName, expiry);
  }
}

export class ClearADAccountExpirationCmdlet implements ICmdlet {
  readonly name = 'clear-adaccountexpiration';
  readonly displayName = 'Clear-ADAccountExpiration';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'PassThru', 'Credential', 'Server', 'AuthType', 'Partition', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    return writeAccountExpiration(ctx, this.displayName, null);
  }
}

const UNMODELLED_ACCOUNT_CONTROL: Readonly<Record<string, string>> = {
  homedirrequired: 'HomedirRequired sets ADS_UF_HOMEDIR_REQUIRED, and no logon path of this simulator reads it.',
  mnslogonaccount: 'MNSLogonAccount marks an MNS logon account, and no logon path of this simulator reads it.',
  trustedtoauthfordelegation: 'TrustedToAuthForDelegation needs S4U2Self protocol transition, which this KDC does not implement.',
  usedeskeyonly: 'UseDESKeyOnly needs DES tickets, and this KDC issues AES256-CTS-HMAC-SHA1-96 only.',
};

export class SetADAccountControlCmdlet implements ICmdlet {
  readonly name = 'set-adaccountcontrol';
  readonly displayName = 'Set-ADAccountControl';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity',
    ...ACCOUNT_CONTROL_FLAGS.map(flag => flag.parameter), 'CannotChangePassword',
    'HomedirRequired', 'MNSLogonAccount', 'TrustedToAuthForDelegation', 'UseDESKeyOnly',
    'Credential', 'Server', 'AuthType', 'PassThru', 'WhatIf', 'Confirm'] as const;
  readonly booleanParameters = [...ACCOUNT_CONTROL_FLAGS.map(flag => flag.parameter), 'CannotChangePassword'];

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADAccountControl');
    const identities = identitiesOf(ctx);
    if (identities.length === 0) {
      ctx.emitError('Set-ADAccountControl : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    for (const [key, reason] of Object.entries(UNMODELLED_ACCOUNT_CONTROL)) {
      if (ctx.named[key] !== undefined) {
        ctx.emitError(`Set-ADAccountControl : ${reason}`);
        return null;
      }
    }
    const flags: Record<string, boolean> = {};
    for (const spec of ACCOUNT_CONTROL_FLAGS) {
      const given = boundBoolean(ctx.named[spec.parameter.toLowerCase()]);
      if (given !== undefined) flags[spec.parameter] = given;
    }
    const cannotChangePassword = boundBoolean(ctx.named['cannotchangepassword']);
    const results: PSValue[] = [];
    for (const identity of identities) {
      if (ctx.named['whatif'] === true) {
        ctx.emit(`What if: Performing the operation "Set" on target "${identity}".`);
        continue;
      }
      const res = ad.setAccountControl(identity, { flags, cannotChangePassword });
      if (!res.ok) { ctx.emitError(`Set-ADAccountControl : ${res.message}`); continue; }
      const audit = auditSinkFor(ctx);
      const subject = subjectUserOf(ctx);
      if (flags['Enabled'] === true) audit?.accountEnabled(identity, subject);
      else if (flags['Enabled'] === false) audit?.accountDisabled(identity, subject);
      if (Object.keys(flags).some(key => key !== 'Enabled') || cannotChangePassword !== undefined) audit?.accountChanged(identity, subject);
      const user = ctx.named['passthru'] === true ? ad.getUser(identity) : null;
      if (user) results.push(userToPSObject(user));
    }
    return results.length === 0 ? null : (results as PSValue);
  }
}

// ── New/Get-ADGroup, Add/Remove-ADGroupMember ────────────────────────────────

export class NewADGroupCmdlet implements ICmdlet {
  readonly name = 'new-adgroup';
  readonly displayName = 'New-ADGroup';
  readonly pipelineByPropertyName = true as const;
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'GroupScope', 'GroupCategory', 'SamAccountName', 'Path', 'Instance',
    'OtherAttributes', 'PassThru', 'Credential', 'Server', 'AuthType', 'WhatIf', 'Confirm',
    ...GROUP_PROPERTY_PARAMETERS] as const;
  readonly parameterValues = { Path: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADGroup');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) { ctx.emitError('New-ADGroup : Cannot process command because of one or more missing mandatory parameters: Name.'); return null; }
    const scopeRaw = ctx.named['groupscope'] ?? ctx.positional[1];
    if (scopeRaw === undefined) {
      ctx.emitError('New-ADGroup : Cannot process command because of one or more missing mandatory parameters: GroupScope.');
      return null;
    }
    const scope = parseGroupScope(psValueToString(scopeRaw));
    if (!scope) {
      ctx.emitError(`New-ADGroup : Cannot validate argument on parameter 'GroupScope'. The argument "${psValueToString(scopeRaw)}" does not belong to the set "${groupScopeNames()}".`);
      return null;
    }
    let category: 'Security' | 'Distribution' = 'Security';
    if (ctx.named['groupcategory'] !== undefined) {
      const matched = parseGroupCategory(psValueToString(ctx.named['groupcategory']));
      if (!matched) {
        ctx.emitError(`New-ADGroup : Cannot validate argument on parameter 'GroupCategory'. The argument "${psValueToString(ctx.named['groupcategory'])}" does not belong to the set "${groupCategoryNames()}".`);
        return null;
      }
      category = matched;
    }
    const sam = psValueToString(ctx.named['samaccountname'] ?? '') || name;
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "New" on target "CN=${name}".`);
      return null;
    }
    const path = ctx.named['path'] !== undefined ? psValueToString(ctx.named['path']) : undefined;
    const res = ad.newGroup(sam, scope, path, category, {
      commonName: name, attributes: groupAttributesFrom(ctx),
    });
    if (!res.ok) { ctx.emitError(`New-ADGroup : ${res.message}`); return null; }
    if (category === 'Security') auditSinkFor(ctx)?.groupCreated(sam, scope === 'DomainLocal' ? 'Local' : scope, subjectUserOf(ctx));
    if (ctx.named['passthru'] !== true) return null;
    const g = ad.getGroup(sam);
    return g ? groupToPSObject(g) : null;
  }
}

export class SetADGroupCmdlet implements ICmdlet {
  readonly name = 'set-adgroup';
  readonly displayName = 'Set-ADGroup';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'PassThru', 'Credential', 'Server', 'AuthType', 'WhatIf', 'Confirm', 'SamAccountName',
    ...GROUP_PROPERTY_PARAMETERS] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADGroup');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError('Set-ADGroup : Cannot process command because of one or more missing mandatory parameters: Identity.'); return null; }
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "Set" on target "${identity}".`);
      return null;
    }
    const attributes = groupAttributesFrom(ctx);
    if (ctx.named['samaccountname'] !== undefined) attributes['sAMAccountName'] = psValueToString(ctx.named['samaccountname']);
    const before = ad.getGroup(identity);
    const res = ad.setGroup(identity, attributes);
    if (!res.ok) { ctx.emitError(`Set-ADGroup : ${res.message}`); return null; }
    const audited = Object.keys(attributes).some((ldap) => ldap !== 'managedBy');
    if (before !== null && before.category === 'Security' && audited) {
      const renamedTo = attributes['sAMAccountName'] !== undefined && attributes['sAMAccountName'].toLowerCase() !== before.sam.toLowerCase()
        ? attributes['sAMAccountName'] : undefined;
      const sink = auditSinkFor(ctx);
      sink?.groupChanged(renamedTo ?? before.sam, before.scope === 'DomainLocal' ? 'Local' : before.scope, subjectUserOf(ctx), renamedTo);
      if (renamedTo !== undefined) sink?.accountRenamed(before.sam, renamedTo, subjectUserOf(ctx));
    }
    if (ctx.named['passthru'] !== true) return null;
    const g = ad.getGroup(identity);
    return g ? groupToPSObject(g) : null;
  }
}

export class GetADGroupCmdlet implements ICmdlet {
  readonly name = 'get-adgroup';
  readonly displayName = 'Get-ADGroup';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter', 'Properties', 'SearchBase', 'SearchScope', 'ShowMemberTimeToLive',
    'Partition', 'Server', 'AuthType', 'Credential'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADGroup');
    if (rejectSearchScope(ctx, 'Get-ADGroup')) return null;
    const vue = adView(ctx, GROUP_DEFAULT_PROPERTIES);
    const render = (g: AdGroupInfo): Record<string, PSValue> =>
      groupToPSObject(g, ctx.named['showmembertimetolive'] === true ? ad.groupMemberLinks(g.sam) : undefined);
    if (ctx.named['filter'] !== undefined) {
      const scoped = ad.listGroups().filter(g => inSearchBase(ctx, g.dn));
      return (filterAdObjects(scoped.map(render), ctx.named['filter']) as Record<string, PSValue>[]).map(vue) as PSValue;
    }
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Get-ADGroup : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const g = ad.getGroup(identity);
    if (!g) { ctx.emitError(`Get-ADGroup : Cannot find an object with identity: '${identity}'.`); return null; }
    return vue(render(g));
  }
}

export class RemoveADGroupCmdlet implements ICmdlet {
  readonly name = 'remove-adgroup';
  readonly displayName = 'Remove-ADGroup';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Remove-ADGroup');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Remove-ADGroup : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const existing = ad.getGroup(identity);
    const res = ad.removeGroup(identity);
    if (!res.ok) { ctx.emitError(`Remove-ADGroup : ${res.message}`); return null; }
    if (existing !== null && existing.category === 'Security') {
      auditSinkFor(ctx)?.groupDeleted(existing.sam, existing.scope === 'DomainLocal' ? 'Local' : existing.scope, subjectUserOf(ctx));
    }
    return null;
  }
}

function membersOf(ctx: CmdletContext): string[] {
  const raw = ctx.named['members'] ?? ctx.positional[1];
  if (raw === undefined) return [];
  return (Array.isArray(raw) ? raw : [raw]).map(psValueToString).filter(m => m !== '');
}

function timeSpanSecondsOf(ctx: CmdletContext, key: string): number | null | 'invalid' {
  const raw = ctx.named[key];
  if (raw === undefined) return null;
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const total = (raw as Record<string, PSValue>).TotalSeconds;
    if (total !== undefined) return Math.round(Number(total));
    return 'invalid';
  }
  const match = /^(?:(\d+)\.)?(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(psValueToString(raw).trim());
  if (!match) return 'invalid';
  return Math.round(parseInt(match[1] ?? '0', 10) * 86400
    + parseInt(match[2], 10) * 3600 + parseInt(match[3], 10) * 60 + parseFloat(match[4]));
}

export class AddADGroupMemberCmdlet implements ICmdlet {
  readonly name = 'add-adgroupmember';
  readonly displayName = 'Add-ADGroupMember';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'Members', 'DisablePermissiveModify', 'MemberTimeToLive',
    'Partition', 'PassThru', 'Server', 'AuthType', 'Credential', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Add-ADGroupMember');
    const identity = identityOrObjectOf(ctx);
    const members = membersOf(ctx);
    if (!identity || members.length === 0) {
      ctx.emitError("Add-ADGroupMember : Cannot process command because of one or more missing mandatory parameters: Identity Members.");
      return null;
    }
    const ttlSeconds = timeSpanSecondsOf(ctx, 'membertimetolive');
    if (ttlSeconds === 'invalid') {
      ctx.emitError("Add-ADGroupMember : Cannot bind parameter 'MemberTimeToLive'. Cannot convert the value to type \"System.TimeSpan\".");
      return null;
    }
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "Set" on target "${identity}".`);
      return null;
    }
    const res = ad.addGroupMember(identity, members, {
      permissiveModify: ctx.named['disablepermissivemodify'] !== true,
      ttlSeconds: ttlSeconds ?? undefined,
      partition: ctx.named['partition'] !== undefined ? psValueToString(ctx.named['partition']) : undefined,
    });
    if (!res.ok) { ctx.emitError(`Add-ADGroupMember : ${res.message}`); return null; }
    const scope = ad.getGroup(identity)?.scope ?? 'DomainLocal';
    const audit = auditSinkFor(ctx);
    const subject = subjectUserOf(ctx);
    for (const m of members) audit?.groupMemberAdded(identity, m, scope === 'DomainLocal' ? 'Local' : scope, subject);
    if (ctx.named['passthru'] !== true) return null;
    const g = ad.getGroup(identity);
    return g ? groupToPSObject(g) : null;
  }
}

export class RemoveADGroupMemberCmdlet implements ICmdlet {
  readonly name = 'remove-adgroupmember';
  readonly displayName = 'Remove-ADGroupMember';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'Members', 'DisablePermissiveModify', 'Partition',
    'PassThru', 'Server', 'AuthType', 'Credential', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Remove-ADGroupMember');
    const identity = identityOrObjectOf(ctx);
    const members = membersOf(ctx);
    if (!identity || members.length === 0) {
      ctx.emitError("Remove-ADGroupMember : Cannot process command because of one or more missing mandatory parameters: Identity Members.");
      return null;
    }
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "Set" on target "${identity}".`);
      return null;
    }
    if (confirmationDue(ctx, 'High')) {
      ctx.emitError(`Remove-ADGroupMember : ${NON_INTERACTIVE_HOST}`);
      return null;
    }
    const scope = ad.getGroup(identity)?.scope ?? 'DomainLocal';
    const res = ad.removeGroupMember(identity, members, {
      permissiveModify: ctx.named['disablepermissivemodify'] !== true,
      partition: ctx.named['partition'] !== undefined ? psValueToString(ctx.named['partition']) : undefined,
    });
    if (!res.ok) { ctx.emitError(`Remove-ADGroupMember : ${res.message}`); return null; }
    const audit = auditSinkFor(ctx);
    const subject = subjectUserOf(ctx);
    for (const m of members) audit?.groupMemberRemoved(identity, m, scope === 'DomainLocal' ? 'Local' : scope, subject);
    if (ctx.named['passthru'] !== true) return null;
    const g = ad.getGroup(identity);
    return g ? groupToPSObject(g) : null;
  }
}

function leafMembersOf(ad: ReturnType<typeof requireAd>, group: string): ReturnType<ReturnType<typeof requireAd>['getGroupMembers']> {
  const visited = new Set<string>();
  const leaves = new Map<string, ReturnType<typeof ad.getGroupMembers>[number]>();
  const visit = (identity: string): void => {
    if (visited.has(identity.toLowerCase())) return;
    visited.add(identity.toLowerCase());
    for (const member of ad.getGroupMembers(identity)) {
      if (member.objectClass === 'group') visit(member.sam);
      else leaves.set(member.dn.toLowerCase(), member);
    }
  };
  visit(group);
  return [...leaves.values()];
}

export class GetADGroupMemberCmdlet implements ICmdlet {
  readonly name = 'get-adgroupmember';
  readonly displayName = 'Get-ADGroupMember';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Recursive'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADGroupMember');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Get-ADGroupMember : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    if (!ad.getGroup(identity)) { ctx.emitError(`Get-ADGroupMember : Cannot find an object with identity: '${identity}'.`); return null; }
    const members = ctx.named['recursive'] === true ? leafMembersOf(ad, identity) : ad.getGroupMembers(identity);
    return members.map(m => ({
      distinguishedName: m.dn, name: /^CN=((?:\\,|[^,])+)/i.exec(m.dn)?.[1].replace(/\\,/g, ',') ?? m.sam, objectClass: m.objectClass,
      objectGUID: m.guid, SamAccountName: m.sam, SID: securityIdentifierOrNull(m.sid),
    } as Record<string, PSValue>)) as PSValue;
  }
}

export class GetADPrincipalGroupMembershipCmdlet implements ICmdlet {
  readonly name = 'get-adprincipalgroupmembership';
  readonly displayName = 'Get-ADPrincipalGroupMembership';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'Server', 'Credential', 'AuthType',
    'ResourceContextServer', 'ResourceContextPartition'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADPrincipalGroupMembership');
    const identity = identityOrObjectOf(ctx);
    if (!identity) {
      ctx.emitError('Get-ADPrincipalGroupMembership : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    const groups = ad.getPrincipalGroups(identity);
    if (groups === null) {
      ctx.emitError(`Get-ADPrincipalGroupMembership : Cannot find an object with identity: '${identity}'.`);
      return null;
    }
    return groups.map(g => groupToPSObject(g)) as PSValue;
  }
}

export class MoveADObjectCmdlet implements ICmdlet {
  readonly name = 'move-adobject';
  readonly displayName = 'Move-ADObject';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'TargetPath', 'Server', 'Credential', 'AuthType',
    'Partition', 'PassThru', 'WhatIf', 'Confirm'] as const;
  readonly parameterValues = { TargetPath: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Move-ADObject');
    const identity = identityOrObjectOf(ctx);
    const targetPath = ctx.named['targetpath'] !== undefined ? psValueToString(ctx.named['targetpath']) : '';
    if (!identity || !targetPath) {
      ctx.emitError('Move-ADObject : Cannot process command because of one or more missing mandatory parameters: Identity TargetPath.');
      return null;
    }
    if (previewed(ctx, 'Move', identity)) return null;
    const res = ad.moveObject(identity, targetPath);
    if (!res.ok) { ctx.emitError(`Move-ADObject : ${res.message}`); return null; }
    return passedThrough(ctx, () => {
      const moved = ad.getGenericObject(`${identity.split(/(?<!\\),/)[0]},${targetPath}`, false);
      return moved ? genericObjectToPSObject(moved) : null;
    });
  }
}

// ── Get-ADComputer ───────────────────────────────────────────────────────────

export class GetADComputerCmdlet implements ICmdlet {
  readonly name = 'get-adcomputer';
  readonly displayName = 'Get-ADComputer';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter', 'SearchBase', 'SearchScope', 'Properties'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADComputer');
    if (rejectSearchScope(ctx, 'Get-ADComputer')) return null;
    const vue = adView(ctx, COMPUTER_DEFAULT_PROPERTIES);
    if (ctx.named['filter'] !== undefined) {
      const items = filterAdObjects(ad.listComputers().map(computerToPSObject), ctx.named['filter'])
        .filter(o => inSearchBase(ctx, o.DistinguishedName as string));
      return (items as Record<string, PSValue>[]).map(vue) as PSValue;
    }
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Get-ADComputer : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const c = ad.getComputer(identity);
    if (!c) { ctx.emitError(`Get-ADComputer : Cannot find an object with identity: '${identity}'.`); return null; }
    return vue(computerToPSObject(c));
  }
}

/** `Get-ADObject -Filter {ServicePrincipalName -like "*"}` — every user/computer carrying at least one SPN, the basis for duplicate-SPN detection scripts. `-Filter` is accepted but not deeply evaluated (matching this codebase's other AD `-Filter` cmdlets), since the one real use is enumerating SPN-bearing objects. */
/** Every likely-useful property flattened onto one PS object, regardless of `-Properties` (this codebase's other `Get-AD*` cmdlets are equally permissive about `-Properties` filtering — see `Get-ADUser`). */
function genericObjectToPSObject(o: AdGenericObjectInfo): Record<string, PSValue> {
  const get = (attr: string): string => firstOfAttr(o.attributes, attr);
  // Every common property key is ALWAYS present (empty string when the
  // underlying attribute is absent) — `matchesAdFilterClause` treats a
  // MISSING key as an automatic filter pass (it can't tell "no such
  // property on this object type" from "not filtered on"), so a container
  // silently matching `-Filter {SamAccountName -eq "..."}` because it has
  // no SamAccountName at all would otherwise leak into every -Filter result.
  return {
    Name: o.name,
    DistinguishedName: o.dn,
    ObjectClass: o.objectClass,
    ObjectGUID: get('objectguid'),
    isDeleted: o.isDeleted,
    LastKnownParent: o.lastKnownParent ?? '',
    // Real `[DateTime]` typed property — stored as an ISO string at the
    // directory layer (like every other AD attribute), converted here so
    // `-gt`/`-lt` against `(Get-Date)...` compare chronologically instead
    // of falling back to JS's lexicographic Date-to-string coercion.
    whenChanged: (o.whenChanged ? new Date(o.whenChanged) : '') as unknown as PSValue,
    SamAccountName: get('samaccountname'),
    ServicePrincipalName: [...(o.attributes['serviceprincipalname'] ?? [])],
    Department: get('department'),
    Title: get('title'),
    EmailAddress: get('mail'),
    'msDS-DeletedObjectLifetime': get('msds-deletedobjectlifetime'),
  };
}
function genericObjectView(ctx: CmdletContext, o: AdGenericObjectInfo): Record<string, PSValue> {
  const view = genericObjectToPSObject(o);
  const requested = requestedProperties(ctx);
  const shown = new Set(Object.keys(view).map((name) => name.toLowerCase()));
  for (const name of Array.isArray(requested) ? requested as readonly string[] : []) {
    const values = o.attributes[name.toLowerCase()];
    if (values !== undefined && !shown.has(name.toLowerCase())) view[name] = values.length === 1 ? values[0] : [...values];
  }
  return view;
}
function firstOfAttr(attributes: Record<string, string[]>, key: string): string {
  return attributes[key.toLowerCase()]?.[0] ?? '';
}

/**
 * `Get-ADObject` — generic across every object class (PRD AD Recycle
 * Bin's `-IncludeDeletedObjects`/`-SearchBase`, plus the pre-existing
 * SPN-enumeration use `-Filter {ServicePrincipalName -like "*"}`).
 * `-Identity` returns one object (soft-deleted included only with
 * `-IncludeDeletedObjects`); `-Filter` returns every match via the same
 * generic `filterAdObjects` every other `Get-AD*` cmdlet already uses.
 */
export class GetADObjectCmdlet implements ICmdlet {
  readonly name = 'get-adobject';
  readonly displayName = 'Get-ADObject';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter', 'Properties', 'IncludeDeletedObjects', 'SearchBase', 'SearchScope'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADObject');
    if (rejectSearchScope(ctx, 'Get-ADObject')) return null;
    const includeDeleted = ctx.named['includedeletedobjects'] === true;
    const identity = identityOf(ctx);
    if (identity) {
      const o = ad.getGenericObject(identity, includeDeleted);
      if (!o) { ctx.emitError(`Get-ADObject : Cannot find an object with identity: '${identity}'.`); return null; }
      return genericObjectView(ctx, o);
    }
    if (ctx.named['filter'] !== undefined) {
      const searchBase = ctx.named['searchbase'] !== undefined ? psValueToString(ctx.named['searchbase']) : undefined;
      const objects = ad.listGenericObjects({ includeDeleted, searchBaseDn: searchBase }).filter(o => inSearchBase(ctx, o.dn));
      const chain = parseAdFilterChain(ctx.named['filter']);
      if (chain && chain.rest.length === 0 && chain.first.prop.toLowerCase() === 'serviceprincipalname') {
        // Preserve the original SPN-enumeration shorthand: only objects
        // actually carrying an SPN, in the legacy {Name, ServicePrincipalName}
        // shape (`evalAdFilterClause` would otherwise treat an ABSENT
        // property as a pass, matching every object, not just SPN-bearing ones).
        return objects.filter(o => (o.attributes['serviceprincipalname'] ?? []).length > 0)
          .map(o => ({ Name: o.name, ServicePrincipalName: [...(o.attributes['serviceprincipalname'] ?? [])] } as Record<string, PSValue>)) as PSValue;
      }
      return filterAdObjects(objects.map((o) => genericObjectView(ctx, o)), ctx.named['filter']) as PSValue;
    }
    return [];
  }
}

function attributeTable(raw: PSValue | undefined): Record<string, string> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw as Record<string, PSValue>).map(([name, value]) => [name, psValueToString(value)])) : {};
}

export class NewADObjectCmdlet implements ICmdlet {
  readonly name = 'new-adobject';
  readonly displayName = 'New-ADObject';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Type', 'Path', 'Description', 'DisplayName', 'OtherAttributes', 'PassThru', 'Credential', 'Server', 'AuthType'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADObject');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    const type = psValueToString(ctx.named['type'] ?? ctx.positional[1] ?? '');
    const missing = [['Name', name], ['Type', type]].filter(([, value]) => value === '').map(([parameter]) => parameter);
    if (missing.length > 0) { ctx.emitError(`New-ADObject : ${missingMandatoryMessage(missing)}`); return null; }
    const attributes = attributeTable(ctx.named['otherattributes']);
    if (ctx.named['description'] !== undefined) attributes.description = psValueToString(ctx.named['description']);
    if (ctx.named['displayname'] !== undefined) attributes.displayName = psValueToString(ctx.named['displayname']);
    const path = psValueToString(ctx.named['path'] ?? '');
    const res = ad.newGenericObject(name, type, path, attributes);
    if (!res.ok) { ctx.emitError(`New-ADObject : ${res.message}`); return null; }
    if (ctx.named['passthru'] !== true) return null;
    const created = ad.listGenericObjects({ includeDeleted: false, searchBaseDn: path || undefined }).find(o => o.name === name);
    return created ? genericObjectToPSObject(created) : null;
  }
}

/** `Set-ADObject -Identity <dn> -Replace @{attr = value}` — writes arbitrary attributes directly, e.g. `msDS-DeletedObjectLifetime` on the Configuration NC's Directory Service object. */
export class SetADObjectCmdlet implements ICmdlet {
  readonly name = 'set-adobject';
  readonly displayName = 'Set-ADObject';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Replace', 'PassThru'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADObject');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Set-ADObject : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const raw = ctx.named['replace'];
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      ctx.emitError('Set-ADObject : Cannot process command because of one or more missing mandatory parameters: Replace.');
      return null;
    }
    const res = ad.setGenericObject(identity, attributeTable(raw));
    if (!res.ok) { ctx.emitError(`Set-ADObject : ${res.message}`); return null; }
    return passedThrough(ctx, () => {
      const written = ad.getGenericObject(identity, false);
      return written ? genericObjectToPSObject(written) : null;
    });
  }
}

/** Accepts either a plain `-Identity "dn"` string or a piped `Get-ADObject` result object (`$DeletedUser`, whose `.DistinguishedName` names the real object). */
function identityOrDnOf(ctx: CmdletContext): string {
  let raw = ctx.named['identity'] ?? ctx.positional[0];
  // A single-match `Get-ADObject -Filter {...}` result is still a
  // one-element PSValue[] (its `filterAdObjects` return type is always an
  // array) — real PowerShell would have unwrapped that to a lone object
  // on the pipeline, but a plain variable assignment here doesn't, so
  // `$DeletedUser` from `$DeletedUser = Get-ADObject -Filter ...` is a
  // 1-element array, not a bare record.
  if (Array.isArray(raw) && raw.length === 1) raw = raw[0];
  if (raw !== undefined && typeof raw === 'object' && raw !== null && !Array.isArray(raw) && 'DistinguishedName' in (raw as Record<string, PSValue>)) {
    return psValueToString((raw as Record<string, PSValue>).DistinguishedName);
  }
  return psValueToString(raw ?? '');
}

export class RestoreADObjectCmdlet implements ICmdlet {
  readonly name = 'restore-adobject';
  readonly displayName = 'Restore-ADObject';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'NewName', 'TargetPath', 'Server', 'Credential', 'AuthType', 'Partition', 'PassThru', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Restore-ADObject');
    const identity = identityOrDnOf(ctx);
    if (!identity) { ctx.emitError(`Restore-ADObject : ${missingMandatoryMessage(['Identity'])}`); return null; }
    if (previewed(ctx, 'Restore', identity)) return null;
    const text = (name: string): string | undefined => (ctx.named[name] === undefined ? undefined : psValueToString(ctx.named[name]));
    const guid = firstOfAttr(ad.getGenericObject(identity, true)?.attributes ?? {}, 'objectguid');
    const res = ad.restoreObject(identity, text('targetpath'), text('newname'));
    if (!res.ok) { ctx.emitError(`Restore-ADObject : ${res.message}`); return null; }
    return passedThrough(ctx, () => {
      const restored = ad.getGenericObject(guid, false);
      return restored ? genericObjectToPSObject(restored) : null;
    });
  }
}

export class RemoveADObjectCmdlet implements ICmdlet {
  readonly name = 'remove-adobject';
  readonly displayName = 'Remove-ADObject';
  readonly aliases = [] as const;
  readonly pipelineByValue = 'Identity';
  readonly parameters = ['Identity', 'IncludeDeletedObjects', 'Recursive', 'Server', 'Credential', 'AuthType', 'Partition', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Remove-ADObject');
    const identity = identityOrDnOf(ctx);
    if (!identity) { ctx.emitError(`Remove-ADObject : ${missingMandatoryMessage(['Identity'])}`); return null; }
    if (previewed(ctx, 'Remove', identity)) return null;
    const res = ad.removeObject(identity, { recursive: ctx.named['recursive'] === true, includeDeleted: ctx.named['includedeletedobjects'] === true });
    if (!res.ok) ctx.emitError(`Remove-ADObject : ${res.message}`);
    return null;
  }
}

/** `Get-ADOptionalFeature -Filter {Name -eq "Recycle Bin Feature"}` — the one optional feature this simulator models. */
export class GetADOptionalFeatureCmdlet implements ICmdlet {
  readonly name = 'get-adoptionalfeature';
  readonly displayName = 'Get-ADOptionalFeature';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADOptionalFeature');
    const toPSObject = (f: { name: string; enabledScopes: string[] }): Record<string, PSValue> =>
      ({ Name: f.name, EnabledScopes: [...f.enabledScopes] });
    const name = identityOf(ctx) || 'Recycle Bin Feature';
    const feature = ad.getOptionalFeature(name);
    if (!feature) { ctx.emitError(`Get-ADOptionalFeature : Cannot find an optional feature with identity: '${name}'.`); return null; }
    if (ctx.named['filter'] !== undefined) return filterAdObjects([toPSObject(feature)], ctx.named['filter']) as PSValue;
    return toPSObject(feature);
  }
}

/** `Enable-ADOptionalFeature -Identity "Recycle Bin Feature" -Scope ForestOrConfigurationSet -Target <domain>` — irreversible, matching real AD (no `Disable-ADOptionalFeature` cmdlet exists). */
export class EnableADOptionalFeatureCmdlet implements ICmdlet {
  readonly name = 'enable-adoptionalfeature';
  readonly displayName = 'Enable-ADOptionalFeature';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Scope', 'Target', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Enable-ADOptionalFeature');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Enable-ADOptionalFeature : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const scopeDn = `CN=Partitions,${ad.getConfigurationNamingContext()}`;
    const res = ad.enableOptionalFeature(identity, scopeDn);
    if (!res.ok) { ctx.emitError(`Enable-ADOptionalFeature : ${res.message}`); return null; }
    return null;
  }
}

/** `Get-ADRootDSE` — currently just `configurationNamingContext`, the one attribute `Set-ADObject`/`Get-ADObject` scripts targeting the Configuration NC actually read. */
export class GetADRootDSECmdlet implements ICmdlet {
  readonly name = 'get-adrootdse';
  readonly displayName = 'Get-ADRootDSE';
  readonly aliases = [] as const;
  readonly parameters = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADRootDSE');
    return { configurationNamingContext: ad.getConfigurationNamingContext() } as Record<string, PSValue>;
  }
}

// ─── Managed Service Accounts (gMSA/sMSA) ──────────────────────────────────

/** `Add-KdsRootKey -EffectiveImmediately` — the real prerequisite `New-ADServiceAccount` (for a gMSA) refuses without. */
export class AddKdsRootKeyCmdlet implements ICmdlet {
  readonly name = 'add-kdsrootkey';
  readonly displayName = 'Add-KdsRootKey';
  readonly aliases = [] as const;
  readonly parameters = ['EffectiveImmediately', 'EffectiveTime'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Add-KdsRootKey');
    const key = ad.addKdsRootKey();
    return { KeyId: key.keyId, EffectiveTime: new Date(key.effectiveTime) } as Record<string, PSValue>;
  }
}

export class GetKdsRootKeyCmdlet implements ICmdlet {
  readonly name = 'get-kdsrootkey';
  readonly displayName = 'Get-KdsRootKey';
  readonly aliases = [] as const;
  readonly parameters = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-KdsRootKey');
    const key = ad.getKdsRootKey();
    if (!key) return null;
    const created = new Date(key.effectiveTime);
    return {
      KeyId: key.keyId, EffectiveTime: created, CreationTime: created,
      IsEfficientlyDeleted: false, VersionNumber: 1, KdfAlgorithm: 'SP800_108_CTR_HMAC',
    } as Record<string, PSValue>;
  }
}

function serviceAccountToPSObject(a: AdServiceAccountInfo): Record<string, PSValue> {
  return {
    Name: a.sam.replace(/\$$/, ''),
    DistinguishedName: a.dn,
    SamAccountName: a.sam,
    ObjectClass: a.isGroupManaged ? 'msDS-GroupManagedServiceAccount' : 'msDS-ManagedServiceAccount',
    DNSHostName: a.dnsHostName,
    Description: a.description,
    ServicePrincipalNames: [...a.servicePrincipalNames],
    ManagedPasswordInterval: a.managedPasswordIntervalDays,
    PrincipalsAllowedToRetrieveManagedPassword: [...a.principalsAllowed],
    PasswordLastSet: (a.passwordLastSet ?? '') as unknown as PSValue,
    HostComputer: a.hostComputerDn,
  };
}

/** `New-ADServiceAccount` — a gMSA (`-PrincipalsAllowedToRetrieveManagedPassword`, multi-computer) or an sMSA (`-RestrictToSingleComputer`, linked later via `Add-ADComputerServiceAccount`). */
export class NewADServiceAccountCmdlet implements ICmdlet {
  readonly name = 'new-adserviceaccount';
  readonly displayName = 'New-ADServiceAccount';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'DNSHostName', 'Description', 'PrincipalsAllowedToRetrieveManagedPassword', 'ManagedPasswordIntervalInDays', 'Path', 'RestrictToSingleComputer'] as const;
  readonly parameterValues = { Path: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADServiceAccount');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) { ctx.emitError('New-ADServiceAccount : Cannot process command because of one or more missing mandatory parameters: Name.'); return null; }
    const dnsHostName = psValueToString(ctx.named['dnshostname'] ?? '');
    const description = ctx.named['description'] !== undefined ? psValueToString(ctx.named['description']) : undefined;
    const path = ctx.named['path'] !== undefined ? psValueToString(ctx.named['path']) : undefined;
    const principalsRaw = ctx.named['principalsallowedtoretrievemanagedpassword'];
    const principalsAllowed = principalsRaw !== undefined
      ? (Array.isArray(principalsRaw) ? principalsRaw.map(psValueToString) : [psValueToString(principalsRaw)])
      : undefined;
    const managedPasswordIntervalDays = ctx.named['managedpasswordintervalindays'] !== undefined
      ? Number(psValueToString(ctx.named['managedpasswordintervalindays'])) : undefined;
    const restrictToSingleComputer = ctx.named['restricttosinglecomputer'] === true;
    const res = ad.newServiceAccount(name, { dnsHostName, description, path, principalsAllowed, managedPasswordIntervalDays, restrictToSingleComputer });
    if (!res.ok) { ctx.emitError(`New-ADServiceAccount : ${res.message}`); return null; }
    const a = ad.getServiceAccount(name);
    return a ? serviceAccountToPSObject(a) : null;
  }
}

export class GetADServiceAccountCmdlet implements ICmdlet {
  readonly name = 'get-adserviceaccount';
  readonly displayName = 'Get-ADServiceAccount';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Properties'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADServiceAccount');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Get-ADServiceAccount : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const a = ad.getServiceAccount(identity);
    if (!a) { ctx.emitError(`Get-ADServiceAccount : Cannot find an object with identity: '${identity}'.`); return null; }
    return serviceAccountToPSObject(a);
  }
}

/** `Set-ADServiceAccount -ServicePrincipalNames @{ Add = @(...) }`. */
export class SetADServiceAccountCmdlet implements ICmdlet {
  readonly name = 'set-adserviceaccount';
  readonly displayName = 'Set-ADServiceAccount';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'ServicePrincipalNames'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADServiceAccount');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Set-ADServiceAccount : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const raw = ctx.named['serviceprincipalnames'];
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      const rec = raw as Record<string, PSValue>;
      const addRaw = rec['Add'] ?? rec['add'];
      const addSpns = addRaw !== undefined ? (Array.isArray(addRaw) ? addRaw.map(psValueToString) : [psValueToString(addRaw)]) : [];
      if (addSpns.length) {
        const res = ad.addServiceAccountSpns(identity, addSpns);
        if (!res.ok) { ctx.emitError(`Set-ADServiceAccount : ${res.message}`); return null; }
      }
    }
    return null;
  }
}

/** `Add-ADComputerServiceAccount -Identity <computer> -ServiceAccount <sMSA>` — links an sMSA to its exclusive host computer. */
export class AddADComputerServiceAccountCmdlet implements ICmdlet {
  readonly name = 'add-adcomputerserviceaccount';
  readonly displayName = 'Add-ADComputerServiceAccount';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'ServiceAccount'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Add-ADComputerServiceAccount');
    const identity = identityOf(ctx);
    const serviceAccount = psValueToString(ctx.named['serviceaccount'] ?? '');
    if (!identity || !serviceAccount) {
      ctx.emitError('Add-ADComputerServiceAccount : Cannot process command because of one or more missing mandatory parameters: Identity, ServiceAccount.');
      return null;
    }
    const res = ad.addComputerServiceAccount(identity, serviceAccount);
    if (!res.ok) { ctx.emitError(`Add-ADComputerServiceAccount : ${res.message}`); return null; }
    return null;
  }
}

/** `Get-ADReplicationConnection -Filter *` — this DC's connection objects to its replication partners. */
export class GetADReplicationConnectionCmdlet implements ICmdlet {
  readonly name = 'get-adreplicationconnection';
  readonly displayName = 'Get-ADReplicationConnection';
  readonly aliases = [] as const;
  readonly parameters = ['Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADReplicationConnection');
    return ad.listReplicationConnections().map(c => ({
      Name: c.name, AutoGenerated: c.autoGenerated,
      ReplicateFromDirectoryServer: c.replicateFromDirectoryServer,
      InterSiteTransportProtocol: c.interSiteTransportProtocol,
    } as Record<string, PSValue>)) as PSValue;
  }
}

const REPLICATION_SCOPES: readonly AdReplicationScope[] = ['server', 'site', 'domain', 'forest'];

function replicationReports(ctx: CmdletContext, cmdlet: string, direction: 'inbound' | 'outbound'): AdReplicationLinkInfo[] {
  const ad = requireAd(ctx, cmdlet);
  const named = ctx.named['target'] ?? ctx.positional[0] ?? ctx.pipeInput;
  const targets = (Array.isArray(named) ? named : named === null || named === undefined ? [] : [named]).map((target) => (
    target !== null && typeof target === 'object' && !Array.isArray(target) && 'HostName' in target ? psValueToString(target.HostName) : psValueToString(target)));
  const asked = ctx.named['scope'] === undefined ? 'server' : psValueToString(ctx.named['scope']).toLowerCase();
  const scope = REPLICATION_SCOPES.find((candidate) => candidate === asked) ?? 'server';
  return ad.replicationLinksOf(targets, scope, direction).flatMap(({ target, links }) => {
    if (links !== null) return links;
    ctx.emitError(`${cmdlet} : ${UNREACHABLE}`);
    return [];
  });
}

function dateValue(atMs: number | null): PSValue {
  return (atMs === null ? null : new Date(atMs)) as unknown as PSValue;
}

const LINK_FAILURE_TYPE = 'Link';

export class GetADReplicationFailureCmdlet implements ICmdlet {
  readonly name = 'get-adreplicationfailure';
  readonly displayName = 'Get-ADReplicationFailure';
  readonly aliases = [] as const;
  readonly parameters = ['Target', 'Scope', 'EnumerationServer', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const failures = replicationReports(ctx, this.displayName, 'inbound').filter((link) => link.consecutiveFailures > 0).map((link) => ({
      FailureCount: link.consecutiveFailures, FailureType: LINK_FAILURE_TYPE, FirstFailureTime: dateValue(link.firstFailureMs),
      LastError: link.lastResult, Partner: link.partner, PartnerGuid: link.partnerGuid, Server: link.server,
    } as Record<string, PSValue>));
    return filterAdObjects(failures, ctx.named['filter']) as PSValue;
  }
}

const PARTNER_DIRECTIONS: Readonly<Record<string, ReadonlyArray<readonly ['Inbound' | 'Outbound', 'inbound' | 'outbound']>>> = {
  inbound: [['Inbound', 'inbound']],
  outbound: [['Outbound', 'outbound']],
  both: [['Inbound', 'inbound'], ['Outbound', 'outbound']],
};

const PARTITION_KEYWORDS: Readonly<Record<string, RegExp>> = {
  default: /^DC=(?!(?:Domain|Forest)DnsZones,)/i, schema: /^CN=Schema,/i, configuration: /^CN=Configuration,/i,
};

export class GetADReplicationPartnerMetadataCmdlet implements ICmdlet {
  readonly name = 'get-adreplicationpartnermetadata';
  readonly displayName = 'Get-ADReplicationPartnerMetadata';
  readonly aliases = [] as const;
  readonly parameters = ['Target', 'Scope', 'Partition', 'PartnerType', 'EnumerationServer', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const partnerType = ctx.named['partnertype'] === undefined ? 'inbound' : psValueToString(ctx.named['partnertype']).toLowerCase();
    const asked = (stringListArg(ctx, 'partition') ?? ['default']).map((name) => name.toLowerCase());
    const wanted = (partition: string): boolean => asked.some((name) => name === '*' || name === partition.toLowerCase() || PARTITION_KEYWORDS[name]?.test(partition) === true);
    const rows = (PARTNER_DIRECTIONS[partnerType] ?? PARTNER_DIRECTIONS.inbound).flatMap(([label, direction]) => (
      replicationReports(ctx, this.displayName, direction).flatMap((link) => link.partitions.filter(wanted).map((partition) => partnerMetadata(link, partition, label)))));
    return filterAdObjects(rows, ctx.named['filter']) as PSValue;
  }
}

function partnerMetadata(link: AdReplicationLinkInfo, partition: string, partnerType: string): Record<string, PSValue> {
  return {
    CompressChanges: false, ConsecutiveReplicationFailures: link.consecutiveFailures, DisableScheduledSync: false, IgnoreChangeNotifications: false,
    IntersiteTransport: null, IntersiteTransportGuid: null, IntersiteTransportType: 'IP', LastChangeUsn: link.lastChangeUsn,
    LastReplicationAttempt: dateValue(link.lastAttemptMs), LastReplicationResult: link.lastResult, LastReplicationSuccess: dateValue(link.lastSuccessMs),
    Partition: partition, PartitionGuid: guidFromText(`naming context:${partition.toLowerCase()}`), Partner: link.partner, PartnerAddress: link.partnerAddress,
    PartnerGuid: link.partnerGuid, PartnerInvocationId: link.partnerInvocationId, PartnerType: partnerType, ScheduledSync: true, Server: link.server,
    SyncOnStartup: true, TwoWaySync: false, UsnFilter: link.lastChangeUsn, Writable: true,
  };
}

type AccountSearch = (account: Record<string, PSValue>, now: Date, period: AccountSearchPeriod) => boolean;

interface AccountSearchPeriod {
  readonly dateTime: Date | null;
  readonly days: number | undefined;
}

const DEFAULT_INACTIVE_DAYS = 15;
const DEFAULT_EXPIRING_DAYS = 10;

const PERIODIC_ACCOUNT_SEARCHES: ReadonlySet<string> = new Set(['accountexpiring', 'accountinactive']);

const ACCOUNT_SEARCHES: Readonly<Record<string, AccountSearch>> = {
  accountexpiring: (account, now, period) => {
    const until = period.dateTime?.getTime() ?? now.getTime() + (period.days ?? DEFAULT_EXPIRING_DAYS) * DAY_MS;
    const expiry = account.AccountExpirationDate;
    return expiry instanceof Date && expiry.getTime() > now.getTime() && expiry.getTime() <= until;
  },
  accountinactive: (account, now, period) => {
    const since = period.dateTime?.getTime() ?? now.getTime() - (period.days ?? DEFAULT_INACTIVE_DAYS) * DAY_MS;
    return !(account.LastLogonDate instanceof Date) || account.LastLogonDate.getTime() < since;
  },
  accountdisabled: account => account.Enabled === false,
  accountexpired: (account, now) => account.AccountExpirationDate instanceof Date && account.AccountExpirationDate.getTime() <= now.getTime(),
  lockedout: account => account.LockedOut === true,
  passwordexpired: account => account.PasswordExpired === true,
  passwordneverexpires: account => account.PasswordNeverExpires === true,
};

const FOUND_ACCOUNT_PROPERTIES = [
  'AccountExpirationDate', 'DistinguishedName', 'Enabled', 'LastLogonDate', 'LockedOut', 'Name', 'ObjectClass', 'ObjectGUID',
  'PasswordExpired', 'PasswordNeverExpires', 'SamAccountName', 'SID', 'UserPrincipalName',
] as const;

export class SearchADAccountCmdlet implements ICmdlet {
  readonly name = 'search-adaccount';
  readonly displayName = 'Search-ADAccount';
  readonly aliases = [] as const;
  readonly parameters = [
    'AccountDisabled', 'AccountExpired', 'AccountExpiring', 'AccountInactive', 'LockedOut', 'PasswordExpired', 'PasswordNeverExpires',
    'DateTime', 'TimeSpan', 'UsersOnly', 'ComputersOnly', 'SearchBase',
  ] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Search-ADAccount');
    const search = Object.keys(ACCOUNT_SEARCHES).find(name => ctx.named[name] === true);
    const periodGiven = ctx.named['datetime'] !== undefined || ctx.named['timespan'] !== undefined;
    const twoPeriods = ctx.named['datetime'] !== undefined && ctx.named['timespan'] !== undefined;
    if (twoPeriods || (periodGiven && !PERIODIC_ACCOUNT_SEARCHES.has(search ?? ''))) {
      ctx.emitError(`Search-ADAccount: ${AMBIGUOUS_PARAMETER_SET}`);
      return null;
    }
    if (search === undefined) return [];
    const period: AccountSearchPeriod = { dateTime: dateTimeIn(ctx, 'datetime'), days: timeSpanIn(ctx, 'timespan', DAY_MS) };
    const now = machineDate(ctx.providers);
    const users = ctx.named['computersonly'] === true ? [] : ad.listUsers().map(u => userWithAccountState(ad, now, u));
    const computers = ctx.named['usersonly'] === true ? [] : ad.listComputers().map((c): Record<string, PSValue> => ({
      AccountExpirationDate: '', DistinguishedName: c.dn, Enabled: c.enabled, LockedOut: false, Name: c.name, ObjectClass: 'computer',
      LastLogonDate: (c.lastLogonDate ?? '') as unknown as PSValue,
      ObjectGUID: c.guid ?? '', PasswordExpired: false, PasswordNeverExpires: false, SamAccountName: c.sam ?? `${c.name}$`, SID: securityIdentifierOrNull(c.sid), UserPrincipalName: '',
    }));
    return [...users, ...computers]
      .filter(account => inSearchBase(ctx, psValueToString(account.DistinguishedName)) && ACCOUNT_SEARCHES[search](account, now, period))
      .map(account => Object.fromEntries(FOUND_ACCOUNT_PROPERTIES.map(property => [property, account[property]]))) as PSValue;
  }
}

// ── Set-ADComputer (PRD-Windows-Server-Advanced.md §5 P10) ──────────────────

export class SetADComputerCmdlet implements ICmdlet {
  readonly name = 'set-adcomputer';
  readonly displayName = 'Set-ADComputer';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'AllowedToDelegateTo', 'SamAccountName', 'PassThru'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADComputer');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError('Set-ADComputer : Cannot process command because of one or more missing mandatory parameters: Identity.'); return null; }
    if (ctx.named['allowedtodelegateto'] !== undefined || ctx.named['samaccountname'] === undefined) {
      const res = ad.setComputerAllowedToDelegateTo(identity, stringArrayOf(ctx, 'allowedtodelegateto'));
      if (!res.ok) { ctx.emitError(`Set-ADComputer : ${res.message}`); return null; }
      auditSinkFor(ctx)?.computerChanged(identity.endsWith('$') ? identity : `${identity}$`, subjectUserOf(ctx), {});
    }
    const newSam = ctx.named['samaccountname'] === undefined ? undefined : psValueToString(ctx.named['samaccountname']);
    if (newSam !== undefined) {
      const oldSam = identity.endsWith('$') ? identity : `${identity}$`;
      if (newSam.toLowerCase() !== oldSam.toLowerCase()) {
        const res = ad.setComputerSamAccountName(identity, newSam);
        if (!res.ok) { ctx.emitError(`Set-ADComputer : ${res.message}`); return null; }
        auditSinkFor(ctx)?.computerChanged(newSam, subjectUserOf(ctx), { SamAccountName: newSam });
        auditSinkFor(ctx)?.accountRenamed(oldSam, newSam, subjectUserOf(ctx));
      }
    }
    return passedThrough(ctx, () => {
      const computer = ad.getComputer(newSam ?? identity);
      return computer ? computerToPSObject(computer) : null;
    });
  }
}

export class SetADAccountPasswordCmdlet implements ICmdlet {
  readonly name = 'set-adaccountpassword';
  readonly displayName = 'Set-ADAccountPassword';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Reset', 'NewPassword', 'OldPassword', 'Credential', 'PassThru'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADAccountPassword');
    const identity = identityOf(ctx);
    if (!identity) {
      ctx.emitError('Set-ADAccountPassword : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    const newPassword = securePasswordOf(ctx, 'newpassword');
    if (!newPassword) {
      ctx.emitError('Set-ADAccountPassword : Cannot process command because of one or more missing mandatory parameters: NewPassword.');
      return null;
    }
    const res = ad.setUser(identity, { password: newPassword });
    if (!res.ok) { ctx.emitError(`Set-ADAccountPassword : ${res.message}`); return null; }
    auditSinkFor(ctx)?.passwordReset(identity, subjectUserOf(ctx));
    return writtenUser(ctx, ad, identity);
  }
}

// ── New/Get-ADOrganizationalUnit ─────────────────────────────────────────────

export class NewADOrganizationalUnitCmdlet implements ICmdlet {
  readonly name = 'new-adorganizationalunit';
  readonly pipelineByPropertyName = true as const;
  readonly displayName = 'New-ADOrganizationalUnit';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Path', 'Instance', 'OtherAttributes', 'ProtectedFromAccidentalDeletion',
    'PassThru', 'Credential', 'Server', 'AuthType', 'WhatIf', 'Confirm', ...OU_PROPERTY_PARAMETERS] as const;
  readonly booleanParameters = OU_BOOLEAN_PARAMETERS;
  readonly parameterValues = { Path: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADOrganizationalUnit');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) { ctx.emitError('New-ADOrganizationalUnit : Cannot process command because of one or more missing mandatory parameters: Name.'); return null; }
    const path = ctx.named['path'] !== undefined ? psValueToString(ctx.named['path']) : undefined;
    const protectedFlag = boundBoolean(ctx.named['protectedfromaccidentaldeletion']) ?? true;
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "New" on target "OU=${name}${path ? `,${path}` : ''}".`);
      return null;
    }
    const res = ad.newOrganizationalUnit(name, path, {
      attributes: ouAttributesFrom(ctx), protected: protectedFlag,
    });
    if (!res.ok) { ctx.emitError(`New-ADOrganizationalUnit : ${res.message}`); return null; }
    if (ctx.named['passthru'] !== true) return null;
    const ou = ad.getOrganizationalUnit(name);
    return ou ? ouToPSObject(ou) : null;
  }
}

export class SetADOrganizationalUnitCmdlet implements ICmdlet {
  readonly name = 'set-adorganizationalunit';
  readonly displayName = 'Set-ADOrganizationalUnit';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'ProtectedFromAccidentalDeletion', 'PassThru', 'Credential',
    'Server', 'AuthType', 'WhatIf', 'Confirm', ...OU_PROPERTY_PARAMETERS] as const;
  readonly booleanParameters = OU_BOOLEAN_PARAMETERS;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADOrganizationalUnit');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError('Set-ADOrganizationalUnit : Cannot process command because of one or more missing mandatory parameters: Identity.'); return null; }
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "Set" on target "${identity}".`);
      return null;
    }
    const res = ad.setOrganizationalUnit(identity, ouAttributesFrom(ctx), boundBoolean(ctx.named['protectedfromaccidentaldeletion']));
    if (!res.ok) { ctx.emitError(`Set-ADOrganizationalUnit : ${res.message}`); return null; }
    if (ctx.named['passthru'] !== true) return null;
    const ou = ad.getOrganizationalUnit(identity);
    return ou ? ouToPSObject(ou) : null;
  }
}

export class RemoveADOrganizationalUnitCmdlet implements ICmdlet {
  readonly name = 'remove-adorganizationalunit';
  readonly displayName = 'Remove-ADOrganizationalUnit';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Recursive', 'Credential', 'Server', 'AuthType', 'WhatIf', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Remove-ADOrganizationalUnit');
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError('Remove-ADOrganizationalUnit : Cannot process command because of one or more missing mandatory parameters: Identity.'); return null; }
    if (ctx.named['whatif'] === true) {
      ctx.emit(`What if: Performing the operation "Remove" on target "${identity}".`);
      return null;
    }
    const res = ad.removeOrganizationalUnit(identity, ctx.named['recursive'] === true);
    if (!res.ok) ctx.emitError(`Remove-ADOrganizationalUnit : ${res.message}`);
    return null;
  }
}

export class GetADOrganizationalUnitCmdlet implements ICmdlet {
  readonly name = 'get-adorganizationalunit';
  readonly displayName = 'Get-ADOrganizationalUnit';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter', 'Properties', 'SearchBase', 'SearchScope', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADOrganizationalUnit');
    if (rejectSearchScope(ctx, 'Get-ADOrganizationalUnit')) return null;
    const vue = adView(ctx, OU_DEFAULT_PROPERTIES);
    if (ctx.named['filter'] !== undefined) {
      const scoped = ad.listOrganizationalUnits().filter(ou => inSearchBase(ctx, ou.dn));
      return (filterAdObjects(scoped.map(ouToPSObject), ctx.named['filter']) as Record<string, PSValue>[]).map(vue) as PSValue;
    }
    const identity = identityOf(ctx);
    if (!identity) { ctx.emitError("Get-ADOrganizationalUnit : Cannot process command because of one or more missing mandatory parameters: Identity."); return null; }
    const ou = ad.getOrganizationalUnit(identity);
    if (!ou) { ctx.emitError(`Get-ADOrganizationalUnit : Cannot find an object with identity: '${identity}'.`); return null; }
    return vue(ouToPSObject(ou));
  }
}

// ── Sites (PRD-Windows-Server-Advanced.md §5 P6) ────────────────────────────
// No ISTG/KCC data is exposed anywhere in this section — real AD's
// `InterSiteTopologyGenerator`/`/kcc`/`/istg`/`/bridgeheads` are all
// explicitly out of scope (PRD-Repadmin.md §0.2, inherited from
// PRD-Windows-Server-Advanced.md §2.2): replication partners and site
// membership are declared explicitly (`Move-ADDirectoryServer`), never
// automatically computed/elected.

function siteToPSObject(s: AdSiteInfo): Record<string, PSValue> {
  return { Name: s.name, DistinguishedName: s.dn };
}

/** `-Identity` that also accepts a piped `Get-ADReplicationSite` object (its `.Name`). */
function pipedSiteIdentity(ctx: CmdletContext): string {
  const identity = identityOf(ctx);
  if (identity) return identity;
  if (ctx.pipeInput !== null && typeof ctx.pipeInput === 'object' && !Array.isArray(ctx.pipeInput)) {
    return psValueToString((ctx.pipeInput as Record<string, PSValue>)['Name'] ?? '');
  }
  return '';
}

export class NewADReplicationSiteCmdlet implements ICmdlet {
  readonly name = 'new-adreplicationsite';
  readonly displayName = 'New-ADReplicationSite';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Description'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADReplicationSite');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) {
      ctx.emitError('New-ADReplicationSite : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const description = ctx.named['description'] !== undefined ? psValueToString(ctx.named['description']) : undefined;
    const res = ad.newReplicationSite(name, description);
    if (!res.ok) { ctx.emitError(`New-ADReplicationSite : ${res.message}`); return null; }
    const sites = ad.listReplicationSites();
    const created = sites.find(s => s.name.toLowerCase() === name.toLowerCase());
    return created ? siteToPSObject(created) : null;
  }
}

/** `Set-ADReplicationSite -Identity <old> -Name <new>` — the only settable field this simulator models (site descriptions/options aren't separately mutable beyond creation). */
export class SetADReplicationSiteCmdlet implements ICmdlet {
  readonly name = 'set-adreplicationsite';
  readonly displayName = 'Set-ADReplicationSite';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Name'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADReplicationSite');
    const identity = pipedSiteIdentity(ctx);
    const newName = ctx.named['name'] !== undefined ? psValueToString(ctx.named['name']) : '';
    if (!identity || !newName) {
      ctx.emitError('Set-ADReplicationSite : Cannot process command because of one or more missing mandatory parameters: Identity Name.');
      return null;
    }
    const res = ad.renameReplicationSite(identity, newName);
    if (!res.ok) { ctx.emitError(`Set-ADReplicationSite : ${res.message}`); return null; }
    return null;
  }
}

export class GetADReplicationSiteCmdlet implements ICmdlet {
  readonly name = 'get-adreplicationsite';
  readonly displayName = 'Get-ADReplicationSite';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADReplicationSite');
    const sites = ad.listReplicationSites();
    const identity = identityOf(ctx);
    if (!identity) return sites.map(siteToPSObject);
    const match = sites.find(s => s.name.toLowerCase() === identity.toLowerCase());
    if (!match) { ctx.emitError(`Get-ADReplicationSite : Cannot find an object with identity: '${identity}'.`); return null; }
    return siteToPSObject(match);
  }
}

function subnetToPSObject(s: AdSubnetInfo): Record<string, PSValue> {
  return { Name: s.cidr, DistinguishedName: s.dn, Site: s.site, Description: s.description };
}

export class NewADReplicationSubnetCmdlet implements ICmdlet {
  readonly name = 'new-adreplicationsubnet';
  readonly displayName = 'New-ADReplicationSubnet';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Site', 'Description'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADReplicationSubnet');
    const cidr = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!cidr) {
      ctx.emitError('New-ADReplicationSubnet : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const site = ctx.named['site'] !== undefined ? psValueToString(ctx.named['site']) : '';
    if (!site) {
      ctx.emitError('New-ADReplicationSubnet : Cannot process command because of one or more missing mandatory parameters: Site.');
      return null;
    }
    const description = ctx.named['description'] !== undefined ? psValueToString(ctx.named['description']) : undefined;
    const res = ad.newReplicationSubnet(cidr, site, description);
    if (!res.ok) { ctx.emitError(`New-ADReplicationSubnet : ${res.message}`); return null; }
    return null;
  }
}

export class GetADReplicationSubnetCmdlet implements ICmdlet {
  readonly name = 'get-adreplicationsubnet';
  readonly displayName = 'Get-ADReplicationSubnet';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADReplicationSubnet');
    const subnets = ad.listReplicationSubnets();
    const identity = identityOf(ctx);
    if (!identity || identity === '*') return subnets.map(subnetToPSObject);
    const match = subnets.find(s => s.cidr.toLowerCase() === identity.toLowerCase());
    if (!match) { ctx.emitError(`Get-ADReplicationSubnet : Cannot find an object with identity: '${identity}'.`); return null; }
    return subnetToPSObject(match);
  }
}

// ── Site links — bookkeeping only (PRD-Repadmin.md §0.2): cost/frequency/
// transport/schedule are stored and reported exactly as an admin set them,
// never consulted to actually pace or route replication. ─────────────────

function siteLinkToPSObject(l: AdSiteLinkInfo): Record<string, PSValue> {
  return {
    Name: l.name, DistinguishedName: l.dn, SitesIncluded: [...l.sitesIncluded],
    Cost: l.cost, ReplicationFrequencyInMinutes: l.replicationFrequencyInMinutes,
    InterSiteTransportProtocol: l.interSiteTransportProtocol, Description: l.description,
  };
}

function sitesIncludedOf(ctx: CmdletContext): string[] {
  const raw = ctx.named['sitesincluded'];
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw.map(psValueToString) : [psValueToString(raw)];
}

export class NewADReplicationSiteLinkCmdlet implements ICmdlet {
  readonly name = 'new-adreplicationsitelink';
  readonly displayName = 'New-ADReplicationSiteLink';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'SitesIncluded', 'Cost', 'ReplicationFrequencyInMinutes', 'InterSiteTransportProtocol', 'Description'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADReplicationSiteLink');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    const sitesIncluded = sitesIncludedOf(ctx);
    if (!name || sitesIncluded.length === 0) {
      ctx.emitError('New-ADReplicationSiteLink : Cannot process command because of one or more missing mandatory parameters: Name SitesIncluded.');
      return null;
    }
    const cost = ctx.named['cost'] !== undefined ? Number(ctx.named['cost']) : undefined;
    const replicationFrequencyInMinutes = ctx.named['replicationfrequencyinminutes'] !== undefined ? Number(ctx.named['replicationfrequencyinminutes']) : undefined;
    const transportRaw = ctx.named['intersitetransportprotocol'] !== undefined ? psValueToString(ctx.named['intersitetransportprotocol']) : undefined;
    const transport = transportRaw === 'SMTP' ? 'SMTP' as const : transportRaw === 'IP' ? 'IP' as const : undefined;
    const description = ctx.named['description'] !== undefined ? psValueToString(ctx.named['description']) : undefined;
    const res = ad.newReplicationSiteLink(name, sitesIncluded, { cost, replicationFrequencyInMinutes, transport, description });
    if (!res.ok) { ctx.emitError(`New-ADReplicationSiteLink : ${res.message}`); return null; }
    const link = ad.getReplicationSiteLink(name);
    return link ? siteLinkToPSObject(link) : null;
  }
}

export class GetADReplicationSiteLinkCmdlet implements ICmdlet {
  readonly name = 'get-adreplicationsitelink';
  readonly displayName = 'Get-ADReplicationSiteLink';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADReplicationSiteLink');
    const identity = identityOf(ctx);
    if (!identity || identity === '*') return ad.listReplicationSiteLinks().map(siteLinkToPSObject);
    const link = ad.getReplicationSiteLink(identity);
    if (!link) { ctx.emitError(`Get-ADReplicationSiteLink : Cannot find an object with identity: '${identity}'.`); return null; }
    return siteLinkToPSObject(link);
  }
}

/** `Set-ADReplicationSiteLink -Identity <name> [-Cost] [-ReplicationFrequencyInMinutes] [-SitesIncluded] [-Description] [-ReplicationSchedule]` — `-ReplicationSchedule` is accepted (an `ActiveDirectorySchedule` object, see `MiscCmdlets.ts`'s `New-Object` branch) but nothing here stores a schedule grid; no window enforcement is modeled (PRD-Repadmin.md §0.2). */
export class SetADReplicationSiteLinkCmdlet implements ICmdlet {
  readonly name = 'set-adreplicationsitelink';
  readonly displayName = 'Set-ADReplicationSiteLink';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Cost', 'ReplicationFrequencyInMinutes', 'SitesIncluded', 'Description', 'ReplicationSchedule'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADReplicationSiteLink');
    const identity = identityOf(ctx);
    if (!identity) {
      ctx.emitError('Set-ADReplicationSiteLink : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    const patch: { cost?: number; replicationFrequencyInMinutes?: number; sitesIncluded?: string[]; description?: string } = {};
    if (ctx.named['cost'] !== undefined) patch.cost = Number(ctx.named['cost']);
    if (ctx.named['replicationfrequencyinminutes'] !== undefined) patch.replicationFrequencyInMinutes = Number(ctx.named['replicationfrequencyinminutes']);
    if (ctx.named['sitesincluded'] !== undefined) patch.sitesIncluded = sitesIncludedOf(ctx);
    if (ctx.named['description'] !== undefined) patch.description = psValueToString(ctx.named['description']);
    const res = ad.setReplicationSiteLink(identity, patch);
    if (!res.ok) { ctx.emitError(`Set-ADReplicationSiteLink : ${res.message}`); return null; }
    return null;
  }
}

// ── Move-ADDirectoryServer (PRD-Windows-Server-Advanced.md §5 P6) ──────────

export class MoveADDirectoryServerCmdlet implements ICmdlet {
  readonly name = 'move-addirectoryserver';
  readonly displayName = 'Move-ADDirectoryServer';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Site'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Move-ADDirectoryServer');
    const identity = identityOf(ctx);
    const site = ctx.named['site'] !== undefined ? psValueToString(ctx.named['site']) : '';
    if (!identity || !site) {
      ctx.emitError('Move-ADDirectoryServer : Cannot process command because of one or more missing mandatory parameters: Identity Site.');
      return null;
    }
    const res = ad.moveDirectoryServer(identity, site);
    if (!res.ok) { ctx.emitError(res.message); return null; }
    return null;
  }
}

// ── Get-ADReplicationUpToDatenessVectorTable (PRD-Windows-Server-Advanced.md §5 P12) ──

export class GetADReplicationUpToDatenessVectorTableCmdlet implements ICmdlet {
  readonly name = 'get-adreplicationuptodatenessvectortable';
  readonly displayName = 'Get-ADReplicationUpToDatenessVectorTable';
  readonly aliases = [] as const;
  readonly parameters = ['Target'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADReplicationUpToDatenessVectorTable');
    return ad.listUpToDatenessVector().map(row => ({
      Server: row.server, UsnFilter: row.usnFilter, LastReplicationSuccess: row.lastReplicationSuccess,
    }) as Record<string, PSValue>) as PSValue;
  }
}

// ── Extensible schema (PRD-Windows-Server-Advanced.md §5 P7, RFC 4512) ─────

function stringArrayOf(ctx: CmdletContext, key: string): string[] {
  const raw = ctx.named[key];
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw.map(psValueToString) : [psValueToString(raw)];
}

export class NewADAttributeCmdlet implements ICmdlet {
  readonly name = 'new-adattribute';
  readonly displayName = 'New-ADAttribute';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'AttributeSyntax', 'SingleValued'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADAttribute');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) {
      ctx.emitError('New-ADAttribute : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const syntax = ctx.named['attributesyntax'] !== undefined ? psValueToString(ctx.named['attributesyntax']) : 'string';
    const singleValued = ctx.named['singlevalued'] !== undefined ? Boolean(ctx.named['singlevalued']) : true;
    const res = ad.newAttribute({ ldapDisplayName: name, attributeSyntax: syntax, isSingleValued: singleValued });
    if (!res.ok) { ctx.emitError(`New-ADAttribute : ${res.message}`); return null; }
    return null;
  }
}

export class NewADObjectClassCmdlet implements ICmdlet {
  readonly name = 'new-adobjectclass';
  readonly displayName = 'New-ADObjectClass';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Category', 'MustContain', 'MayContain', 'SubClassOf'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADObjectClass');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) {
      ctx.emitError('New-ADObjectClass : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const categoryRaw = ctx.named['category'] !== undefined ? psValueToString(ctx.named['category']) : 'structural';
    const category = (['structural', 'auxiliary', 'abstract'] as const).includes(categoryRaw as never)
      ? (categoryRaw as 'structural' | 'auxiliary' | 'abstract') : 'structural';
    const subClassOf = ctx.named['subclassof'] !== undefined ? psValueToString(ctx.named['subclassof']) : undefined;
    const res = ad.newObjectClass({
      ldapDisplayName: name, objectClassCategory: category,
      mustContain: stringArrayOf(ctx, 'mustcontain'), mayContain: stringArrayOf(ctx, 'maycontain'),
      subClassOf,
    });
    if (!res.ok) { ctx.emitError(`New-ADObjectClass : ${res.message}`); return null; }
    return null;
  }
}

// ── Multi-domain forest (PRD-Windows-Server-Advanced.md §5 P8) ─────────────

export class NewADDomainCmdlet implements ICmdlet {
  readonly name = 'new-addomain';
  readonly displayName = 'New-ADDomain';
  readonly aliases = [] as const;
  readonly parameters = ['NewDomainName', 'DomainNetbiosName', 'ParentDomainName', 'Credential', 'Server', 'SafeModeAdministratorPassword', 'InstallDns'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADDomain');
    const newDomainName = psValueToString(ctx.named['newdomainname'] ?? ctx.positional[0] ?? '');
    if (!newDomainName) {
      ctx.emitError('New-ADDomain : Cannot process command because of one or more missing mandatory parameters: NewDomainName.');
      return null;
    }
    const parentDomainName = ctx.named['parentdomainname'] !== undefined ? psValueToString(ctx.named['parentdomainname']) : '';
    if (!parentDomainName) {
      ctx.emitError('New-ADDomain : Cannot process command because of one or more missing mandatory parameters: ParentDomainName.');
      return null;
    }
    const credential = namedCredential(ctx, 'credential');
    if (!credential) {
      ctx.emitError('New-ADDomain : Cannot process command because of one or more missing mandatory parameters: Credential.');
      return null;
    }
    const server = ctx.named['server'] !== undefined ? psValueToString(ctx.named['server']) : '';
    if (!server) {
      ctx.emitError('New-ADDomain : Cannot process command because of one or more missing mandatory parameters: Server.');
      return null;
    }
    const password = securePasswordOf(ctx, 'safemodeadministratorpassword');
    if (!password) {
      ctx.emitError('New-ADDomain : Cannot process command because of one or more missing mandatory parameters: SafeModeAdministratorPassword.');
      return null;
    }
    const { username, password: credentialPassword } = credential;
    const netbiosName = ctx.named['domainnetbiosname'] !== undefined ? psValueToString(ctx.named['domainnetbiosname']) : undefined;
    const res = ad.newDomain(newDomainName, netbiosName, parentDomainName, server, username, credentialPassword, password, { installDns: installDnsOf(ctx) });
    if (!res.ok) { ctx.emitError(res.message); return null; }
    return { Message: 'Success.', Context: 'DCPromo', RebootRequired: false, Status: 0 } as Record<string, PSValue>;
  }
}

export class GetADForestCmdlet implements ICmdlet {
  readonly name = 'get-adforest';
  readonly displayName = 'Get-ADForest';
  readonly aliases = [] as const;
  readonly parameters = ['Identity'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADForest');
    const forest = ad.getForest();
    return forestToPSObject(forest);
  }
}

function forestToPSObject(f: AdForestInfo): Record<string, PSValue> {
  return {
    ForestMode: f.functionalLevel,
    Domains: f.domains.map(d => d.dnsName),
    RootDomain: f.domains.find(d => !d.parentDnsName)?.dnsName ?? '',
    SchemaMaster: f.schemaMaster,
    DomainNamingMaster: f.domainNamingMaster,
  };
}

// ── Get-ADDomain ─────────────────────────────────────────────────────────

export class GetADDomainCmdlet implements ICmdlet {
  readonly name = 'get-addomain';
  readonly displayName = 'Get-ADDomain';
  readonly aliases = [] as const;
  readonly parameters = ['Identity'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADDomain');
    const domain = ad.getDomain();
    return {
      DNSRoot: domain.dnsRoot,
      NetBIOSName: domain.netBiosName,
      DomainMode: domain.domainMode,
      InfrastructureMaster: domain.infrastructureMaster,
      PDCEmulator: domain.pdcEmulator,
      RIDMaster: domain.ridMaster,
    } as Record<string, PSValue>;
  }
}

// ── Move-ADDirectoryServerOperationMasterRole (FSMO transfer/seizure) ────

export class MoveADDirectoryServerOperationMasterRoleCmdlet implements ICmdlet {
  readonly name = 'move-addirectoryserveroperationmasterrole';
  readonly displayName = 'Move-ADDirectoryServerOperationMasterRole';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'OperationMasterRole', 'Force', 'Confirm'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Move-ADDirectoryServerOperationMasterRole');
    const identity = identityOf(ctx);
    if (!identity) {
      ctx.emitError('Move-ADDirectoryServerOperationMasterRole : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    const rolesRaw = ctx.named['operationmasterrole'];
    if (rolesRaw === undefined) {
      ctx.emitError('Move-ADDirectoryServerOperationMasterRole : Cannot process command because of one or more missing mandatory parameters: OperationMasterRole.');
      return null;
    }
    const roles = (Array.isArray(rolesRaw) ? rolesRaw : [rolesRaw]).map(psValueToString);
    const force = ctx.named['force'] === true;
    const res = ad.moveOperationMasterRole(identity, roles, force, directoryTargetOf(ctx));
    if (!res.ok) ctx.emitError(`Move-ADDirectoryServerOperationMasterRole : ${res.message}`);
    return null;
  }
}

// ── Trusts + cross-realm referrals (PRD-Windows-Server-Advanced.md §5 P9) ──

const TRUST_DIRECTIONS = ['Inbound', 'Outbound', 'Bidirectional'] as const;

export class NewADTrustCmdlet implements ICmdlet {
  readonly name = 'new-adtrust';
  readonly displayName = 'New-ADTrust';
  readonly aliases = [] as const;
  readonly parameters = ['Target', 'Direction', 'Transitive', 'Credential', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADTrust');
    const target = psValueToString(ctx.named['target'] ?? ctx.positional[0] ?? '');
    if (!target) {
      ctx.emitError('New-ADTrust : Cannot process command because of one or more missing mandatory parameters: Target.');
      return null;
    }
    const server = ctx.named['server'] !== undefined ? psValueToString(ctx.named['server']) : '';
    if (!server) {
      ctx.emitError('New-ADTrust : Cannot process command because of one or more missing mandatory parameters: Server.');
      return null;
    }
    const credential = namedCredential(ctx, 'credential');
    if (!credential) {
      ctx.emitError('New-ADTrust : Cannot process command because of one or more missing mandatory parameters: Credential.');
      return null;
    }
    const directionRaw = ctx.named['direction'] !== undefined ? psValueToString(ctx.named['direction']) : 'Bidirectional';
    const direction = (TRUST_DIRECTIONS as readonly string[]).includes(directionRaw)
      ? (directionRaw as AdTrustInfo['direction']) : 'Bidirectional';
    const transitive = ctx.named['transitive'] === undefined ? true : Boolean(ctx.named['transitive']);
    const { username, password } = credential;

    const res = ad.newTrust(target, server, direction, transitive, username, password);
    if (!res.ok) { ctx.emitError(res.message); return null; }
    return null;
  }
}

export class GetADTrustCmdlet implements ICmdlet {
  readonly name = 'get-adtrust';
  readonly displayName = 'Get-ADTrust';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADTrust');
    const identity = ctx.named['identity'] !== undefined ? psValueToString(ctx.named['identity']) : psValueToString(ctx.positional[0] ?? '');
    if (identity) {
      const trust = ad.getTrust(identity);
      if (!trust) { ctx.emitError(`Get-ADTrust : Cannot find a trust with identity: '${identity}'.`); return null; }
      return trustToPSObject(trust);
    }
    return ad.listTrusts().map(trustToPSObject);
  }
}

function trustToPSObject(t: AdTrustInfo): Record<string, PSValue> {
  return {
    Target: t.remoteRealm,
    Direction: t.direction,
    TrustAttributes: t.transitive ? 'transitive' : 'nonTransitive',
    ForestTransitive: t.transitive,
  };
}

// ── Password policy: Default Domain Policy + Fine-Grained (PSO) ─────────────

function dateTimeIn(ctx: CmdletContext, key: string): Date | null {
  const raw = ctx.named[key];
  if (raw === undefined) return null;
  if ((raw as unknown) instanceof Date) return raw as unknown as Date;
  const text = psValueToString(raw);
  return text === '' ? null : parseDateTime(text, ctx.providers) ?? new Date(text);
}

function timeSpanIn(ctx: CmdletContext, key: string, unitMs: number): number | undefined {
  const raw = ctx.named[key];
  if (raw === undefined) return undefined;
  if (isTimeSpan(raw)) return Number((raw as Record<string, PSValue>).TotalMilliseconds) / unitMs;
  const text = psValueToString(raw);
  const parsed = text.includes(':') ? parseTimeSpan(text) : null;
  return parsed === null ? Number(text) : parsed / unitMs;
}

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

function passwordPolicyPatchFrom(ctx: CmdletContext): Partial<AdPasswordPolicyInfo> {
  const patch: Partial<AdPasswordPolicyInfo> = {};
  if (ctx.named['minpasswordlength'] !== undefined) patch.minPasswordLength = Number(psValueToString(ctx.named['minpasswordlength']));
  if (ctx.named['passwordhistorycount'] !== undefined) patch.passwordHistoryCount = Number(psValueToString(ctx.named['passwordhistorycount']));
  const maxAge = timeSpanIn(ctx, 'maxpasswordage', DAY_MS); if (maxAge !== undefined) patch.maxPasswordAgeDays = maxAge;
  const minAge = timeSpanIn(ctx, 'minpasswordage', DAY_MS); if (minAge !== undefined) patch.minPasswordAgeDays = minAge;
  if (ctx.named['lockoutthreshold'] !== undefined) patch.lockoutThreshold = Number(psValueToString(ctx.named['lockoutthreshold']));
  const lockDur = timeSpanIn(ctx, 'lockoutduration', MINUTE_MS); if (lockDur !== undefined) patch.lockoutDurationMinutes = lockDur;
  const lockWin = timeSpanIn(ctx, 'lockoutobservationwindow', MINUTE_MS); if (lockWin !== undefined) patch.lockoutObservationWindowMinutes = lockWin;
  if (ctx.named['complexityenabled'] !== undefined) patch.complexityEnabled = ctx.named['complexityenabled'] === true;
  if (ctx.named['reversibleencryptionenabled'] !== undefined) patch.reversibleEncryptionEnabled = ctx.named['reversibleencryptionenabled'] === true;
  return patch;
}

/**
 * Real `Get-ADDefaultDomainPasswordPolicy`/`Get-ADFineGrainedPasswordPolicy`
 * expose `MaxPasswordAge`/`MinPasswordAge`/`LockoutDuration`/
 * `LockoutObservationWindow` as `[TimeSpan]` values (not plain numbers) —
 * that's load-bearing for scripts doing `$user.PasswordLastSet + $MaxAge`
 * date arithmetic (PSRuntime's `applyPlus` Date-branch only extends a Date
 * correctly when the right-hand side is TimeSpan-shaped). Mirror that here.
 */
function policyToPSObject(p: AdPasswordPolicyInfo): Record<string, PSValue> {
  return {
    ComplexityEnabled: p.complexityEnabled,
    LockoutDuration: makeTimeSpan(p.lockoutDurationMinutes * 60000) as unknown as PSValue,
    LockoutObservationWindow: makeTimeSpan(p.lockoutObservationWindowMinutes * 60000) as unknown as PSValue,
    LockoutThreshold: p.lockoutThreshold,
    MaxPasswordAge: makeTimeSpan(p.maxPasswordAgeDays * 86400000) as unknown as PSValue,
    MinPasswordAge: makeTimeSpan(p.minPasswordAgeDays * 86400000) as unknown as PSValue,
    MinPasswordLength: p.minPasswordLength,
    PasswordHistoryCount: p.passwordHistoryCount,
    ReversibleEncryptionEnabled: p.reversibleEncryptionEnabled,
  };
}

function psoToPSObject(p: AdFineGrainedPasswordPolicyInfo): Record<string, PSValue> {
  return { Name: p.name, Precedence: p.precedence, Description: p.description, ...policyToPSObject(p) };
}

export class GetADDefaultDomainPasswordPolicyCmdlet implements ICmdlet {
  readonly name = 'get-addefaultdomainpasswordpolicy';
  readonly displayName = 'Get-ADDefaultDomainPasswordPolicy';
  readonly aliases = [] as const;
  readonly parameters = ['Identity'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADDefaultDomainPasswordPolicy');
    const { ComplexityEnabled, ...rest } = policyToPSObject(ad.getDefaultDomainPasswordPolicy());
    return { ComplexityEnabled, DistinguishedName: rootDnOf(ad.getDomain()?.dnsRoot ?? ''), ...rest };
  }
}

export class SetADDefaultDomainPasswordPolicyCmdlet implements ICmdlet {
  readonly name = 'set-addefaultdomainpasswordpolicy';
  readonly displayName = 'Set-ADDefaultDomainPasswordPolicy';
  readonly aliases = [] as const;
  readonly parameters = [
    'Identity', 'MinPasswordLength', 'PasswordHistoryCount', 'MaxPasswordAge', 'MinPasswordAge',
    'LockoutThreshold', 'LockoutDuration', 'LockoutObservationWindow', 'ComplexityEnabled', 'ReversibleEncryptionEnabled',
  ] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Set-ADDefaultDomainPasswordPolicy');
    const res = ad.setDefaultDomainPasswordPolicy(passwordPolicyPatchFrom(ctx));
    if (!res.ok) ctx.emitError(`Set-ADDefaultDomainPasswordPolicy : ${res.message}`);
    return null;
  }
}

export class NewADFineGrainedPasswordPolicyCmdlet implements ICmdlet {
  readonly name = 'new-adfinegrainedpasswordpolicy';
  readonly displayName = 'New-ADFineGrainedPasswordPolicy';
  readonly aliases = [] as const;
  readonly parameters = [
    'Name', 'Precedence', 'MinPasswordLength', 'PasswordHistoryCount', 'MaxPasswordAge', 'MinPasswordAge',
    'LockoutThreshold', 'LockoutDuration', 'LockoutObservationWindow', 'ComplexityEnabled', 'ReversibleEncryptionEnabled', 'Description',
  ] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'New-ADFineGrainedPasswordPolicy');
    const name = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (!name) {
      ctx.emitError('New-ADFineGrainedPasswordPolicy : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const precedence = Number(psValueToString(ctx.named['precedence'] ?? ''));
    if (!Number.isFinite(precedence) || ctx.named['precedence'] === undefined) {
      ctx.emitError('New-ADFineGrainedPasswordPolicy : Cannot process command because of one or more missing mandatory parameters: Precedence.');
      return null;
    }
    const description = ctx.named['description'] !== undefined ? psValueToString(ctx.named['description']) : undefined;
    const res = ad.newFineGrainedPasswordPolicy(name, precedence, passwordPolicyPatchFrom(ctx), description);
    if (!res.ok) { ctx.emitError(`New-ADFineGrainedPasswordPolicy : ${res.message}`); return null; }
    const pso = ad.getFineGrainedPasswordPolicy(name);
    return pso ? psoToPSObject(pso) : null;
  }
}

/** `Add-ADFineGrainedPasswordPolicySubject` — subjects may be users or groups. */
export class AddADFineGrainedPasswordPolicySubjectCmdlet implements ICmdlet {
  readonly name = 'add-adfinegrainedpasswordpolicysubject';
  readonly displayName = 'Add-ADFineGrainedPasswordPolicySubject';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Subjects'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Add-ADFineGrainedPasswordPolicySubject');
    const identity = identityOf(ctx);
    if (!identity) {
      ctx.emitError('Add-ADFineGrainedPasswordPolicySubject : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    const subjects = stringArrayOf(ctx, 'subjects');
    if (subjects.length === 0) {
      ctx.emitError('Add-ADFineGrainedPasswordPolicySubject : Cannot process command because of one or more missing mandatory parameters: Subjects.');
      return null;
    }
    const res = ad.addFineGrainedPasswordPolicySubject(identity, subjects);
    if (!res.ok) ctx.emitError(`Add-ADFineGrainedPasswordPolicySubject : ${res.message}`);
    return null;
  }
}

export class GetADFineGrainedPasswordPolicyCmdlet implements ICmdlet {
  readonly name = 'get-adfinegrainedpasswordpolicy';
  readonly displayName = 'Get-ADFineGrainedPasswordPolicy';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Filter'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADFineGrainedPasswordPolicy');
    const identity = identityOf(ctx);
    if (identity) {
      const pso = ad.getFineGrainedPasswordPolicy(identity);
      if (!pso) { ctx.emitError(`Get-ADFineGrainedPasswordPolicy : Cannot find an object with identity: '${identity}'.`); return null; }
      return psoToPSObject(pso);
    }
    return ad.listFineGrainedPasswordPolicies().map(psoToPSObject) as PSValue;
  }
}

export class GetADFineGrainedPasswordPolicySubjectCmdlet implements ICmdlet {
  readonly name = 'get-adfinegrainedpasswordpolicysubject';
  readonly displayName = 'Get-ADFineGrainedPasswordPolicySubject';
  readonly aliases = [] as const;
  readonly parameters = ['Identity'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADFineGrainedPasswordPolicySubject');
    const identity = identityOf(ctx);
    if (!identity) {
      ctx.emitError('Get-ADFineGrainedPasswordPolicySubject : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    return ad.listFineGrainedPasswordPolicySubjects(identity).map(n => ({ Name: n } as Record<string, PSValue>)) as PSValue;
  }
}

export class GetADUserResultantPasswordPolicyCmdlet implements ICmdlet {
  readonly name = 'get-aduserresultantpasswordpolicy';
  readonly displayName = 'Get-ADUserResultantPasswordPolicy';
  readonly aliases = [] as const;
  readonly parameters = ['Identity'] as const;

  execute(ctx: CmdletContext): PSValue {
    const ad = requireAd(ctx, 'Get-ADUserResultantPasswordPolicy');
    const identity = identityOrObjectOf(ctx);
    if (!identity) {
      ctx.emitError('Get-ADUserResultantPasswordPolicy : Cannot process command because of one or more missing mandatory parameters: Identity.');
      return null;
    }
    const pso = ad.getResultantPasswordPolicy(identity);
    return pso ? psoToPSObject(pso) : null;
  }
}

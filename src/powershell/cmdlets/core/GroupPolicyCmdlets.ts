import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { PSConversionError } from '@/powershell/runtime/semantics/PSConvert';
import { EnumType } from '@/powershell/runtime/semantics/PSEnum';
import { describeObjectType } from '@/powershell/runtime/semantics/ObjectType';
import { missingMandatoryMessage } from '@/powershell/runtime/semantics/ParameterBindingMessages';
import { GPO_STATUSES } from '@/network/devices/windows/server/ad/adGpo';
import { GPO_PERMISSION_LEVELS, type GpoPermissionLevel } from '@/network/devices/windows/server/ad/gpoSecurity';
import type { GpInheritanceInfo, GpoPermissionInfo } from '@/network/devices/windows/server/ad/DirectoryStore';
import type { GpoLinkInfo } from '@/network/devices/windows/server/ad/AdTypes';
import type { AdOpResult, IGpoProvider, GpoInfo, GpLinkOptions, GpRegistryValueInfo } from '@/powershell/providers/PSProviders';
import { declaredAs, psValueToString, registerPSDisplayFormatter } from '@/powershell/runtime/PSExpansion';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { jobInfoToPS } from './jobInfo';
import { rangeViolation } from '@/powershell/runtime/semantics/rangeViolation';

function requireGpo(ctx: CmdletContext, cmdletName: string): IGpoProvider {
  if (!ctx.providers.gpo) {
    throw new PSRuntimeError(commandNotFoundMessage(cmdletName));
  }
  return ctx.providers.gpo;
}

function enumOf(name: string, members: readonly string[]): EnumType {
  const type = new EnumType(name, 'int32', false, `Microsoft.GroupPolicy.${name}`);
  members.forEach((member, value) => type.add(member, value));
  return type;
}

const GPO_STATUS = enumOf('GpoStatus', GPO_STATUSES);
const TRUSTEE_TYPES = enumOf('TrusteeType', ['Computer', 'User', 'Group']);
const PERMISSION_TYPES = enumOf('GPPermissionType', GPO_PERMISSION_LEVELS);

const LINK_TYPE = 'Microsoft.GroupPolicy.GpoLink';
const TRUSTEE_TYPE = 'Microsoft.GroupPolicy.GPTrustee';
const WMI_FILTER_TYPE = 'Microsoft.GroupPolicy.WmiFilter';

registerPSDisplayFormatter(LINK_TYPE, link => psValueToString(link.DisplayName));
registerPSDisplayFormatter(TRUSTEE_TYPE, trustee => psValueToString(trustee.Name));
registerPSDisplayFormatter(WMI_FILTER_TYPE, filter => psValueToString(filter.Name));

function assigned(property: string, write: () => AdOpResult): void {
  let problem: string;
  try {
    const result = write();
    if (result.ok) return;
    problem = result.message;
  } catch (error) {
    if (!(error instanceof PSConversionError)) throw error;
    problem = error.message;
  }
  throw new PSRuntimeError(`Exception setting "${property}": "${problem}"`);
}

function filterNameOf(value: PSValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && 'Name' in value) return psValueToString((value as Record<string, PSValue>).Name);
  throw new PSConversionError('System.Management.Automation.PSInvalidCastException', `Cannot convert the "${psValueToString(value)}" value of type "${describeObjectType(value)?.name.toLowerCase() ?? ''}" to type "Microsoft.GroupPolicy.WmiFilter".`);
}

function gpoToPSObject(gpo: IGpoProvider, g: GpoInfo): Record<string, PSValue> {
  const version = (count: number): string => `AD Version: ${count}, SysVol Version: ${count}`;
  const date = (iso: string): PSValue => (iso === '' ? '' : new Date(iso)) as unknown as PSValue;
  const current = (): GpoInfo => gpo.getGpo(g.name) ?? g;
  const record = declaredAs({
    DisplayName: g.name, DomainName: g.domainName, Owner: `${g.netbiosName}\\Domain Admins`, Id: g.id,
    GpoStatus: null, Description: g.description,
    CreationTime: date(g.createdAt), ModificationTime: date(g.modifiedAt),
    UserVersion: version(g.versions.user), ComputerVersion: version(g.versions.computer), WmiFilter: null,
  }, 'Microsoft.GroupPolicy.Gpo');
  Object.defineProperty(record, 'GpoStatus', {
    enumerable: true,
    get: () => GPO_STATUS.fromNumber(current().flags),
    set: (value: PSValue) => assigned('GpoStatus', () => gpo.setGpoFlags(g.name, GPO_STATUS.parse(psValueToString(value)).numeric)),
  });
  return Object.defineProperty(record, 'WmiFilter', {
    enumerable: true,
    get: () => (current().wmiFilter === '' ? null : declaredAs({ Name: current().wmiFilter }, WMI_FILTER_TYPE)),
    set: (value: PSValue) => assigned('WmiFilter', () => gpo.setGpoWmiFilter(g.name, filterNameOf(value))),
  });
}

function linkRecord(link: GpoLinkInfo): PSValue {
  return declaredAs({
    GpoId: link.gpoId, DisplayName: link.displayName, Enabled: link.enabled, Enforced: link.enforced, Target: link.target, Order: link.order,
  }, LINK_TYPE);
}

function linkToPSObject(gpo: IGpoProvider, name: string, target: string): PSValue {
  const link = gpo.getGpInheritance(target)?.gpoLinks.find(l => l.displayName.toLowerCase() === name.toLowerCase());
  return link === undefined ? null : linkRecord(link);
}

function inheritanceToPSObject(gpo: IGpoProvider, som: GpInheritanceInfo): PSValue {
  return declaredAs({
    Name: som.containerType === 'Domain' ? gpo.getDomainName() : som.dn.slice(som.dn.indexOf('=') + 1, som.dn.indexOf(',')),
    ContainerType: som.containerType, Path: som.dn, GpoInheritanceBlocked: som.gpoInheritanceBlocked ? 'Yes' : 'No',
    GpoLinks: som.gpoLinks.map(linkRecord), InheritedGpoLinks: som.inheritedGpoLinks.map(linkRecord),
  }, 'Microsoft.GroupPolicy.Som');
}

function registryValueToPSObject(v: GpRegistryValueInfo): Record<string, PSValue> {
  const hive = /^(HKEY_LOCAL_MACHINE|HKLM)/i.test(v.key) ? 'LocalMachine' : 'CurrentUser';
  const keyPath = v.key.replace(/^(HKEY_LOCAL_MACHINE|HKEY_CURRENT_USER|HKLM|HKCU):?\\?/i, '');
  const numeric = v.type === 'DWord' || v.type === 'QWord';
  return {
    FullKeyPath: v.key, Hive: hive, KeyPath: keyPath, ValueName: v.valueName, Type: v.type,
    Value: numeric ? Number(v.value) : v.value, PolicyState: 'Set',
  };
}

function pipedProperty(ctx: CmdletContext, property: string): PSValue | undefined {
  const piped = Array.isArray(ctx.pipeInput) ? ctx.pipeInput[0] : ctx.pipeInput;
  return piped !== null && typeof piped === 'object' ? (piped as Record<string, PSValue>)[property] : undefined;
}

function nameOf(ctx: CmdletContext): string {
  return psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? pipedProperty(ctx, 'DisplayName') ?? '');
}

function gpoNameByGuid(gpo: IGpoProvider, guid: string): string | null {
  const bare = (text: string): string => text.replace(/[{}]/g, '').toLowerCase();
  return gpo.listGpos().find(known => bare(known.id) === bare(guid))?.name ?? null;
}

const missingParameters = (cmdlet: string, parameters: readonly string[]): string => `${cmdlet} : ${missingMandatoryMessage(parameters)}`;

function noSuchGpo(cmdlet: string, name: string, guid = ''): string {
  return guid === '' ? `${cmdlet} : A GPO with the name "${name}" cannot be found.` : `${cmdlet} : Cannot find an object with identity: '${guid}'.`;
}

const YES_NO = new Map([['yes', true], ['true', true], ['no', false], ['false', false]]);

function yesNo(ctx: CmdletContext, cmdlet: string, parameter: string, enumType: string): boolean | undefined | 'invalid' {
  const raw = ctx.named[parameter.toLowerCase()];
  if (raw === undefined) return undefined;
  const text = psValueToString(raw);
  const parsed = YES_NO.get(text.toLowerCase());
  if (parsed !== undefined) return parsed;
  ctx.emitError(`${cmdlet} : Cannot process argument transformation on parameter '${parameter}'. Cannot convert value "${text}" to type "Microsoft.GroupPolicy.${enumType}". Error: "Unable to match the identifier name ${text} to a valid enumerator name. Specify one of the following enumerator names and try again: No, Yes"`);
  return 'invalid';
}

function linkOptionsOf(ctx: CmdletContext, cmdlet: string): GpLinkOptions | 'invalid' {
  const opts: GpLinkOptions = {};
  const enabled = yesNo(ctx, cmdlet, 'LinkEnabled', 'EnableLink');
  const enforced = yesNo(ctx, cmdlet, 'Enforced', 'EnforceLink');
  if (enabled === 'invalid' || enforced === 'invalid') return 'invalid';
  if (enabled !== undefined) opts.linkEnabled = enabled;
  if (enforced !== undefined) opts.enforced = enforced;
  if (ctx.named['order'] !== undefined) {
    const given = psValueToString(ctx.named['order']);
    const order = Number(given);
    const violation = rangeViolation(given, Number.isInteger(order) ? order : 0, 1);
    if (violation !== null) {
      ctx.emitError(`${cmdlet} : Cannot validate argument on parameter 'Order'. ${violation}`);
      return 'invalid';
    }
    opts.order = order;
  }
  return opts;
}

function domainMatches(ctx: CmdletContext, gpo: IGpoProvider, cmdlet: string): boolean {
  const domain = psValueToString(ctx.named['domain'] ?? '');
  if (domain === '' || domain.toLowerCase() === gpo.getDomainName().toLowerCase()) return true;
  ctx.emitError(`${cmdlet} : The domain "${domain}" cannot be reached: this domain controller serves "${gpo.getDomainName()}".`);
  return false;
}

export class NewGPOCmdlet implements ICmdlet {
  readonly name = 'new-gpo';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Comment', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'New-GPO');
    const name = nameOf(ctx);
    if (!name) { ctx.emitError('New-GPO : Cannot process command because of one or more missing mandatory parameters: Name.'); return null; }
    if (!domainMatches(ctx, gpo, 'New-GPO')) return null;
    const comment = ctx.named['comment'] !== undefined ? psValueToString(ctx.named['comment']) : undefined;
    const res = gpo.newGpo(name, comment);
    if (!res.ok) { ctx.emitError(`New-GPO : ${res.message}`); return null; }
    const created = gpo.getGpo(name);
    return created ? gpoToPSObject(gpo, created) : null;
  }
}

export class GetGPOCmdlet implements ICmdlet {
  readonly name = 'get-gpo';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Guid', 'All', 'Domain', 'Server'] as const;
  readonly parameterAliases = PERMISSION_ALIASES;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Get-GPO');
    if (!domainMatches(ctx, gpo, 'Get-GPO')) return null;
    const guid = psValueToString(ctx.named['guid'] ?? '');
    const name = guid === '' ? nameOf(ctx) : gpoNameByGuid(gpo, guid) ?? guid;
    if (name) {
      const g = gpo.getGpo(name);
      if (!g) { ctx.emitError(noSuchGpo('Get-GPO', name, guid)); return null; }
      return gpoToPSObject(gpo, g);
    }
    return gpo.listGpos().map(g => gpoToPSObject(gpo, g));
  }
}

export class RemoveGPOCmdlet implements ICmdlet {
  readonly name = 'remove-gpo';
  readonly displayName = 'Remove-GPO';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'KeepLinks', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Remove-GPO');
    const name = nameOf(ctx);
    if (!name) { ctx.emitError('Remove-GPO : Cannot process command because of one or more missing mandatory parameters: Name.'); return null; }
    if (!domainMatches(ctx, gpo, 'Remove-GPO')) return null;
    const res = gpo.removeGpo(name, ctx.named['keeplinks'] === true);
    if (!res.ok) ctx.emitError(`Remove-GPO : ${res.message}`);
    return null;
  }
}

export class RenameGPOCmdlet implements ICmdlet {
  readonly name = 'rename-gpo';
  readonly displayName = 'Rename-GPO';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'TargetName', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Rename-GPO');
    const name = nameOf(ctx);
    const target = psValueToString(ctx.named['targetname'] ?? '');
    if (!name || !target) { ctx.emitError('Rename-GPO : Cannot process command because of one or more missing mandatory parameters: Name, TargetName.'); return null; }
    if (!domainMatches(ctx, gpo, 'Rename-GPO')) return null;
    const res = gpo.renameGpo(name, target);
    if (!res.ok) { ctx.emitError(`Rename-GPO : ${res.message}`); return null; }
    const renamed = gpo.getGpo(target);
    return renamed ? gpoToPSObject(gpo, renamed) : null;
  }
}

export class NewGPLinkCmdlet implements ICmdlet {
  readonly name = 'new-gplink';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Target', 'LinkEnabled', 'Enforced', 'Order', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'New-GPLink');
    const name = nameOf(ctx);
    const target = psValueToString(ctx.named['target'] ?? '') || gpo.getDomainDn();
    if (!name) { ctx.emitError('New-GPLink : Cannot process command because of one or more missing mandatory parameters: Name.'); return null; }
    if (!domainMatches(ctx, gpo, 'New-GPLink')) return null;
    const options = linkOptionsOf(ctx, 'New-GPLink');
    if (options === 'invalid') return null;
    const res = gpo.newGPLink(name, target, options);
    if (!res.ok) { ctx.emitError(`New-GPLink : ${res.message}`); return null; }
    return linkToPSObject(gpo, name, target);
  }
}

export class SetGPLinkCmdlet implements ICmdlet {
  readonly name = 'set-gplink';
  readonly displayName = 'Set-GPLink';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Target', 'LinkEnabled', 'Enforced', 'Order', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Set-GPLink');
    const name = nameOf(ctx);
    const target = psValueToString(ctx.named['target'] ?? '') || gpo.getDomainDn();
    if (!name) { ctx.emitError('Set-GPLink : Cannot process command because of one or more missing mandatory parameters: Name.'); return null; }
    if (!domainMatches(ctx, gpo, 'Set-GPLink')) return null;
    const options = linkOptionsOf(ctx, 'Set-GPLink');
    if (options === 'invalid') return null;
    const res = gpo.setGpLink(name, target, options);
    if (!res.ok) { ctx.emitError(`Set-GPLink : ${res.message}`); return null; }
    return linkToPSObject(gpo, name, target);
  }
}

export class RemoveGPLinkCmdlet implements ICmdlet {
  readonly name = 'remove-gplink';
  readonly displayName = 'Remove-GPLink';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Target', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Remove-GPLink');
    const name = nameOf(ctx);
    const target = psValueToString(ctx.named['target'] ?? '');
    if (!name || !target) { ctx.emitError('Remove-GPLink : Cannot process command because of one or more missing mandatory parameters: Name, Target.'); return null; }
    if (!domainMatches(ctx, gpo, 'Remove-GPLink')) return null;
    const res = gpo.removeGpLink(name, target);
    if (!res.ok) ctx.emitError(`Remove-GPLink : ${res.message}`);
    return null;
  }
}

export class SetGPRegistryValueCmdlet implements ICmdlet {
  readonly name = 'set-gpregistryvalue';
  readonly displayName = 'Set-GPRegistryValue';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Key', 'ValueName', 'Type', 'Value', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Set-GPRegistryValue');
    const name = nameOf(ctx);
    const key = psValueToString(ctx.named['key'] ?? '');
    const valueName = psValueToString(ctx.named['valuename'] ?? '');
    const type = psValueToString(ctx.named['type'] ?? 'String');
    const value = psValueToString(ctx.named['value'] ?? '');
    if (!name || !key || !valueName) {
      ctx.emitError('Set-GPRegistryValue : Cannot process command because of one or more missing mandatory parameters: Name, Key, ValueName.');
      return null;
    }
    if (!domainMatches(ctx, gpo, 'Set-GPRegistryValue')) return null;
    const res = gpo.setGpRegistryValue(name, key, valueName, type, value);
    if (!res.ok) { ctx.emitError(`Set-GPRegistryValue : ${res.message}`); return null; }
    const changed = gpo.getGpo(name);
    return changed ? gpoToPSObject(gpo, changed) : null;
  }
}

export class GetGPRegistryValueCmdlet implements ICmdlet {
  readonly name = 'get-gpregistryvalue';
  readonly displayName = 'Get-GPRegistryValue';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Key', 'ValueName', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Get-GPRegistryValue');
    const name = nameOf(ctx);
    const key = psValueToString(ctx.named['key'] ?? '');
    const valueName = psValueToString(ctx.named['valuename'] ?? '');
    if (!name || !key) { ctx.emitError('Get-GPRegistryValue : Cannot process command because of one or more missing mandatory parameters: Name, Key.'); return null; }
    if (!domainMatches(ctx, gpo, 'Get-GPRegistryValue')) return null;
    const values = gpo.getGpRegistryValues(name, key, valueName);
    if (values === null) { ctx.emitError(`Get-GPRegistryValue : A GPO with the name "${name}" cannot be found.`); return null; }
    if (values.length === 0) {
      ctx.emitError(`Get-GPRegistryValue : The following Group Policy registry setting was not found: ${key}${valueName ? `\\${valueName}` : ''}`);
      return null;
    }
    return values.map(registryValueToPSObject) as PSValue;
  }
}

export class RemoveGPRegistryValueCmdlet implements ICmdlet {
  readonly name = 'remove-gpregistryvalue';
  readonly displayName = 'Remove-GPRegistryValue';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Key', 'ValueName', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Remove-GPRegistryValue');
    const name = nameOf(ctx);
    const key = psValueToString(ctx.named['key'] ?? '');
    const valueName = psValueToString(ctx.named['valuename'] ?? '');
    if (!name || !key) { ctx.emitError('Remove-GPRegistryValue : Cannot process command because of one or more missing mandatory parameters: Name, Key.'); return null; }
    if (!domainMatches(ctx, gpo, 'Remove-GPRegistryValue')) return null;
    const res = gpo.removeGpRegistryValue(name, key, valueName);
    if (!res.ok) ctx.emitError(`Remove-GPRegistryValue : ${res.message}`);
    return null;
  }
}

export class SetGPInheritanceCmdlet implements ICmdlet {
  readonly name = 'set-gpinheritance';
  readonly displayName = 'Set-GPInheritance';
  readonly aliases = [] as const;
  readonly parameters = ['Target', 'IsBlocked', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Set-GPInheritance');
    const target = psValueToString(ctx.named['target'] ?? '');
    if (!target) { ctx.emitError('Set-GPInheritance : Cannot process command because of one or more missing mandatory parameters: Target.'); return null; }
    if (!domainMatches(ctx, gpo, 'Set-GPInheritance')) return null;
    const blocked = yesNo(ctx, 'Set-GPInheritance', 'IsBlocked', 'BlockInheritance');
    if (blocked === 'invalid') return null;
    const res = gpo.setGpInheritance(target, blocked === true);
    if (!res.ok) { ctx.emitError(`Set-GPInheritance : ${res.message}`); return null; }
    const som = gpo.getGpInheritance(target);
    return som === null ? null : inheritanceToPSObject(gpo, som);
  }
}

export class GetGPInheritanceCmdlet implements ICmdlet {
  readonly name = 'get-gpinheritance';
  readonly displayName = 'Get-GPInheritance';
  readonly aliases = [] as const;
  readonly parameters = ['Target', 'Domain', 'Server'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Get-GPInheritance');
    const target = psValueToString(ctx.named['target'] ?? ctx.positional[0] ?? '');
    if (!target) { ctx.emitError('Get-GPInheritance : Cannot process command because of one or more missing mandatory parameters: Target.'); return null; }
    if (!domainMatches(ctx, gpo, 'Get-GPInheritance')) return null;
    const res = gpo.getGpInheritance(target);
    if (!res) { ctx.emitError(`Get-GPInheritance : Cannot find an object with distinguished name: '${target}'.`); return null; }
    return inheritanceToPSObject(gpo, res);
  }
}

interface PermissionRequest {
  readonly gpos: readonly GpoInfo[];
  readonly trustee: { readonly name: string; readonly type: string } | null;
}

function permissionRequest(ctx: CmdletContext, gpo: IGpoProvider, cmdlet: string, everyGpo: boolean): PermissionRequest | null {
  const piped = ctx.pipeInput === null || ctx.pipeInput === undefined ? [] : Array.isArray(ctx.pipeInput) ? ctx.pipeInput : [ctx.pipeInput];
  const names = [ctx.named['name'] ?? ctx.positional[0]].filter(value => value !== undefined).map(value => psValueToString(value as PSValue));
  const guid = ctx.named['guid'] === undefined ? '' : psValueToString(ctx.named['guid']);
  if (guid === '' && names.length === 0) {
    names.push(...piped.flatMap(item => (item !== null && typeof item === 'object' && 'DisplayName' in item
      ? [psValueToString((item as Record<string, PSValue>).DisplayName)] : [])));
  }
  const all = gpo.listGpos();
  const wanted = everyGpo ? all.map(known => known.name) : guid === '' ? names : [gpoNameByGuid(gpo, guid) ?? ''];
  if (wanted.length === 0) {
    ctx.emitError(missingParameters(cmdlet, ['Name']));
    return null;
  }
  const gpos: GpoInfo[] = [];
  for (const name of wanted) {
    const found = all.find(known => known.name.toLowerCase() === name.toLowerCase());
    if (found === undefined) ctx.emitError(noSuchGpo(cmdlet, name, guid));
    else gpos.push(found);
  }
  if (ctx.named['targetname'] === undefined) return { gpos, trustee: null };
  try {
    return { gpos, trustee: { name: psValueToString(ctx.named['targetname']), type: TRUSTEE_TYPES.parse(psValueToString(ctx.named['targettype'] ?? '')).toString() } };
  } catch (error) {
    if (!(error instanceof PSConversionError)) throw error;
    ctx.emitError(`${cmdlet} : Cannot bind parameter 'TargetType'. ${error.message}`);
    return null;
  }
}

function permissionRecord(info: GpoPermissionInfo): PSValue {
  return declaredAs({
    Trustee: declaredAs({ Name: info.trustee, Sid: info.sid, SidType: info.trusteeType }, TRUSTEE_TYPE),
    TrusteeType: info.trusteeType, Permission: info.permission, Inherited: false,
  }, 'Microsoft.GroupPolicy.GPPermission');
}

const PERMISSION_ALIASES = { Id: 'Guid', DisplayName: 'Name', DomainName: 'Domain', DC: 'Server' } as const;

export class GetGPPermissionCmdlet implements ICmdlet {
  readonly name = 'get-gppermission';
  readonly displayName = 'Get-GPPermission';
  readonly aliases = ['get-gppermissions'] as const;
  readonly parameters = ['Name', 'Guid', 'TargetName', 'TargetType', 'All', 'Domain', 'Server'] as const;
  readonly parameterAliases = PERMISSION_ALIASES;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, this.displayName);
    if (!domainMatches(ctx, gpo, this.displayName)) return null;
    const request = permissionRequest(ctx, gpo, this.displayName, false);
    if (request === null) return null;
    if (request.trustee === null && ctx.named['all'] !== true) {
      ctx.emitError(missingParameters(this.displayName, ['TargetName', 'TargetType']));
      return null;
    }
    return request.gpos.flatMap(({ name }) => {
      const held = gpo.gpoPermissions(name) ?? [];
      if (request.trustee === null) return held.map(permissionRecord);
      const { name: target } = request.trustee;
      const leaf = target.slice(target.lastIndexOf('\\') + 1).toLowerCase();
      const found = held.find(({ trustee }) => trustee.toLowerCase() === leaf || trustee.toLowerCase() === `${leaf}$`);
      if (found === undefined) ctx.emitError(`${this.displayName} : Cannot find an object with identity: '${target}'.`);
      return found === undefined ? [] : [permissionRecord(found)];
    });
  }
}

export class SetGPPermissionCmdlet implements ICmdlet {
  readonly name = 'set-gppermission';
  readonly displayName = 'Set-GPPermission';
  readonly aliases = ['set-gppermissions'] as const;
  readonly parameters = ['Name', 'Guid', 'PermissionLevel', 'TargetName', 'TargetType', 'Replace', 'All', 'Domain', 'Server'] as const;
  readonly parameterAliases = PERMISSION_ALIASES;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, this.displayName);
    if (!domainMatches(ctx, gpo, this.displayName)) return null;
    const missing = ['PermissionLevel', 'TargetName', 'TargetType'].filter(parameter => ctx.named[parameter.toLowerCase()] === undefined);
    if (missing.length > 0) {
      ctx.emitError(missingParameters(this.displayName, missing));
      return null;
    }
    const request = permissionRequest(ctx, gpo, this.displayName, ctx.named['all'] === true);
    if (request === null || request.trustee === null) return null;
    let level: GpoPermissionLevel;
    try {
      level = PERMISSION_TYPES.parse(psValueToString(ctx.named['permissionlevel'])).toString() as GpoPermissionLevel;
    } catch (error) {
      if (!(error instanceof PSConversionError)) throw error;
      ctx.emitError(`${this.displayName} : Cannot bind parameter 'PermissionLevel'. ${error.message}`);
      return null;
    }
    const changed: PSValue[] = [];
    for (const { name } of request.gpos) {
      const result = gpo.setGpoPermission(name, request.trustee, level, ctx.named['replace'] === true);
      const info = result.ok ? gpo.getGpo(name) : null;
      if (!result.ok) ctx.emitError(`${this.displayName} : ${result.message}`);
      if (info !== null) changed.push(gpoToPSObject(gpo, info));
    }
    return changed.length === 1 ? changed[0] : changed;
  }
}

export class InvokeGPUpdateCmdlet implements ICmdlet {
  readonly name = 'invoke-gpupdate';
  readonly aliases = [] as const;
  readonly parameters = ['Computer', 'Target', 'Force', 'Boot', 'LogOff', 'RandomDelayInMinutes', 'Sync', 'AsJob'] as const;

  execute(ctx: CmdletContext): PSValue {
    const gpo = requireGpo(ctx, 'Invoke-GPUpdate');
    const wanted = ctx.named['target'] !== undefined ? psValueToString(ctx.named['target']).toLowerCase() : 'both';
    if (!['both', 'computer', 'user'].includes(wanted)) {
      ctx.emitError(`Invoke-GPUpdate : Cannot validate argument on parameter 'Target'. The argument "${wanted}" does not belong to the set "Computer,User".`);
      return null;
    }
    const maxDelay = ctx.named['randomdelayinminutes'] !== undefined ? Number(psValueToString(ctx.named['randomdelayinminutes'])) : 10;
    if (!Number.isInteger(maxDelay) || maxDelay < 0) {
      ctx.emitError('Invoke-GPUpdate : Cannot validate argument on parameter \'RandomDelayInMinutes\'. The value must be a non-negative integer.');
      return null;
    }
    const delay = gpo.refreshDelayMinutes(maxDelay);
    const computers = ctx.named['computer'] !== undefined
      ? (Array.isArray(ctx.named['computer']) ? ctx.named['computer'] : [ctx.named['computer']]).map(psValueToString).filter(c => c !== '')
      : [];
    const remoting = ctx.providers.remoting;
    const own = remoting?.localComputerName().toLowerCase() ?? '';
    const remote = computers.filter(c => !['.', 'localhost', '127.0.0.1', '::1'].includes(c.toLowerCase())
      && c.toLowerCase() !== own && !c.toLowerCase().startsWith(`${own}.`));
    if (remote.length > 0 && remoting) {
      for (const computer of remote) {
        const outcome = remoting.refreshPolicy(computer, wanted as 'both' | 'computer' | 'user', delay);
        if (!outcome.ok) ctx.emitError(`Invoke-GPUpdate : Cannot connect to ${computer}: ${outcome.error ?? 'Access is denied.'}`);
        else if ((outcome.output ?? '') !== '') ctx.emitError(`Invoke-GPUpdate : ${computer}: ${(outcome.output ?? '').trim()}`);
      }
      return null;
    }
    gpo.waitMinutes(delay);
    const result = gpo.applyPolicy(wanted as 'both' | 'computer' | 'user');
    if (!result.ok) {
      ctx.emitError(`Invoke-GPUpdate : ${result.message}`);
      return null;
    }
    if (ctx.named['asjob'] === true && ctx.providers.jobs) return jobInfoToPS(ctx.providers.jobs.startJob(undefined, [], 0));
    return null;
  }
}

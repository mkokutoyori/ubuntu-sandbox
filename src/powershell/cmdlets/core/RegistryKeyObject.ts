import type { RegistryKeyInfo, RegistryValueType } from '@/network/devices/windows/PSRegistryProvider';
import {
  registryRightsOf, registryRightsText, type RegistryAce, type RegistrySecurity,
} from '@/network/devices/windows/RegistryAccess';
import { joinMultiString, splitMultiString } from '@/network/devices/windows/registryMultiString';
import { REGISTRY_KEY_TYPE } from '@/network/devices/windows/RegistryView';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString } from '@/powershell/runtime/PSExpansion';

const PROVIDER = 'Microsoft.PowerShell.Core\\Registry';

function parentOf(fullName: string): string {
  const cut = fullName.lastIndexOf('\\');
  return cut < 0 ? '' : fullName.slice(0, cut);
}

export function registryNotes(info: RegistryKeyInfo): Record<string, PSValue> {
  const parent = parentOf(info.fullName);
  return {
    PSPath: `${PROVIDER}::${info.fullName}`,
    PSParentPath: parent === '' ? '' : `${PROVIDER}::${parent}`,
    PSChildName: info.fullName.slice(parent === '' ? 0 : parent.length + 1),
    PSDrive: info.drive,
    PSProvider: PROVIDER,
  };
}

const HEX_BYTES = /^(?:[0-9a-f]{2})+$/i;

export interface StoredRegistryValue { readonly value: string | number; readonly kind: RegistryValueType | undefined }

export function storedRegistryValue(raw: PSValue, kind: RegistryValueType | undefined): StoredRegistryValue {
  if (typeof raw === 'number') return { value: raw, kind };
  if (!Array.isArray(raw)) return { value: psValueToString(raw ?? ''), kind };
  if (kind === 'Binary') return { value: raw.map((byte) => Number(byte).toString(16).padStart(2, '0')).join(''), kind };
  if (kind === undefined || kind === 'MultiString') return { value: joinMultiString(raw.map(psValueToString)), kind: 'MultiString' };
  return { value: psValueToString(raw), kind };
}

function shownRegistryValue(value: RegistryKeyInfo['values'][number] | undefined): PSValue {
  if (value === undefined) return null;
  if (value.type === 'MultiString') return splitMultiString(String(value.value));
  if (value.type === 'Binary' && HEX_BYTES.test(String(value.value))) return (String(value.value).match(/../g) ?? []).map((byte) => parseInt(byte, 16));
  return value.value;
}

export function shownRegistryValues(info: RegistryKeyInfo): Record<string, PSValue> {
  return Object.fromEntries(info.values.map((value) => [value.name, shownRegistryValue(value)]));
}

export function registryKeyObject(info: RegistryKeyInfo): PSValue {
  const valueNamed = (name: PSValue) => info.values.find((value) => value.name.toLowerCase() === (psValueToString(name) || '(default)').toLowerCase());
  const record: Record<string, PSValue> = {
    Name: info.fullName,
    Property: info.values.map((value) => value.name),
    SubKeyCount: info.subkeyNames.length,
    ValueCount: info.values.length,
    PSIsContainer: true,
    ...registryNotes(info),
  };
  const hidden: Record<string, unknown> = {
    __type: REGISTRY_KEY_TYPE,
    __values: info.values,
    GetValue: (name: PSValue) => shownRegistryValue(valueNamed(name)),
    GetValueKind: (name: PSValue) => valueNamed(name)?.type ?? null,
    GetValueNames: () => info.values.map((value) => value.name),
    GetSubKeyNames: () => [...info.subkeyNames],
    toString: () => info.fullName,
  };
  for (const [name, value] of Object.entries(hidden)) Object.defineProperty(record, name, { value, enumerable: false });
  return record;
}

export function registryAccessRule(args: readonly PSValue[]): Record<string, PSValue> {
  const long = args.length > 3;
  return {
    RegistryRights: registryRightsText(registryRightsOf(psValueToString(args[1] ?? '')) ?? 0),
    AccessControlType: psValueToString(args[long ? 4 : 2] ?? 'Allow'),
    IdentityReference: psValueToString(args[0] ?? ''),
    IsInherited: false,
    InheritanceFlags: psValueToString(long ? args[2] ?? 'None' : 'None'),
    PropagationFlags: psValueToString(long ? args[3] ?? 'None' : 'None'),
  };
}

export function shownRegistryRules(security: RegistrySecurity): Record<string, PSValue>[] {
  return security.rules.map((ace) => ({
    RegistryRights: registryRightsText(ace.rights),
    AccessControlType: ace.type === 'allow' ? 'Allow' : 'Deny',
    IdentityReference: ace.principal,
    IsInherited: ace.inherited === true,
    InheritanceFlags: ace.containerInherit ? 'ContainerInherit' : 'None',
    PropagationFlags: ace.inheritOnly === true ? 'InheritOnly' : 'None',
  }));
}

export function registryRulesFrom(shown: readonly Record<string, PSValue>[]): RegistryAce[] {
  return shown.flatMap((rule): RegistryAce[] => {
    const text = (name: string): string => psValueToString(rule[name] ?? '');
    const rights = registryRightsOf(text('RegistryRights'));
    if (rights === null || text('IdentityReference') === '') return [];
    return [{
      principal: text('IdentityReference'), type: text('AccessControlType') === 'Deny' ? 'deny' : 'allow', rights,
      containerInherit: /containerinherit/i.test(text('InheritanceFlags')),
      ...(/inheritonly/i.test(text('PropagationFlags')) ? { inheritOnly: true } : {}),
      ...(rule['IsInherited'] === true ? { inherited: true } : {}),
    }];
  });
}

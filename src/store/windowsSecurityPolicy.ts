import type { WindowsPC } from '@/network/devices/WindowsPC';
import type { AuditPolicyState } from '@/network/devices/windows/WindowsAuditPolicy';
import type { WindowsAccountsPolicyState } from '@/network/devices/windows/security/WindowsAccountsPolicy';
import type { SmbServerSettingValue } from '@/network/devices/windows/SmbServerConfiguration';

export interface WindowsSecurityPolicyState {
  accounts?: Partial<WindowsAccountsPolicyState>;
  audit?: Partial<AuditPolicyState>;
  userRights?: Record<string, string[]>;
  smbServer?: Record<string, SmbServerSettingValue>;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function accountsDelta(device: WindowsPC, twin: WindowsPC): Partial<WindowsAccountsPolicyState> | undefined {
  const live = device.accountsPolicy.snapshot();
  const factory = twin.accountsPolicy.snapshot();
  const changed = (Object.keys(live) as Array<keyof WindowsAccountsPolicyState>).filter((key) => live[key] !== factory[key]);
  if (changed.length === 0) return undefined;
  return Object.fromEntries(changed.map((key) => [key, live[key]])) as Partial<WindowsAccountsPolicyState>;
}

function auditDelta(device: WindowsPC, twin: WindowsPC): Partial<AuditPolicyState> | undefined {
  const live = device.auditPolicy.exportState();
  const factory = twin.auditPolicy.exportState();
  const factorySubcategories = new Map(factory.subcategories.map((s) => [s.name, s]));
  const subcategories = live.subcategories.filter((s) => !same(s, factorySubcategories.get(s.name)));
  const options = Object.fromEntries(Object.entries(live.options).filter(([name, value]) => factory.options[name as keyof typeof factory.options] !== value));
  const delta: Partial<AuditPolicyState> = {
    ...(subcategories.length > 0 ? { subcategories } : {}),
    ...(Object.keys(options).length > 0 ? { options } : {}),
    ...(same(live.perUser, factory.perUser) ? {} : { perUser: live.perUser }),
    ...(same(live.resourceSacl, factory.resourceSacl) ? {} : { resourceSacl: live.resourceSacl }),
    ...(live.securityDescriptor === factory.securityDescriptor ? {} : { securityDescriptor: live.securityDescriptor }),
  };
  return Object.keys(delta).length > 0 ? delta : undefined;
}

function userRightsDelta(device: WindowsPC, twin: WindowsPC): Record<string, string[]> | undefined {
  const live = new Map(device.userRights.entries());
  const factory = new Map(twin.userRights.entries());
  const names = [...new Set([...live.keys(), ...factory.keys()])];
  const changed = names.filter((name) => !same(live.get(name) ?? [], factory.get(name) ?? []));
  if (changed.length === 0) return undefined;
  return Object.fromEntries(changed.map((name) => [name, [...(live.get(name) ?? [])]]));
}

function smbServerDelta(device: WindowsPC, twin: WindowsPC): Record<string, SmbServerSettingValue> | undefined {
  const factory = new Map(twin.smbServerConfiguration.snapshot());
  const changed = device.smbServerConfiguration.snapshot().filter(([name, value]) => factory.get(name) !== value);
  return changed.length === 0 ? undefined : Object.fromEntries(changed);
}

export function captureWindowsSecurityPolicy(device: WindowsPC, twin: WindowsPC): WindowsSecurityPolicyState | undefined {
  const accounts = accountsDelta(device, twin);
  const audit = auditDelta(device, twin);
  const userRights = userRightsDelta(device, twin);
  const smbServer = smbServerDelta(device, twin);
  if (!accounts && !audit && !userRights && !smbServer) return undefined;
  return {
    ...(accounts ? { accounts } : {}), ...(audit ? { audit } : {}), ...(userRights ? { userRights } : {}), ...(smbServer ? { smbServer } : {}),
  };
}

export function restoreWindowsSecurityPolicy(device: WindowsPC, state: WindowsSecurityPolicyState): void {
  if (state.accounts) device.accountsPolicy.restore(state.accounts);
  if (state.audit) device.auditPolicy.importState(state.audit);
  for (const [right, holders] of Object.entries(state.userRights ?? {})) device.userRights.assign(right, holders);
  for (const [name, value] of Object.entries(state.smbServer ?? {})) device.smbServerConfiguration.set(name, value);
}

import type { GpoSettings } from './AdTypes';
import { decodeGpLink, normalisedPolicyKey } from './AdTypes';
import { COMPUTER_SETTINGS_DISABLED, USER_SETTINGS_DISABLED } from './adGpo';
import { mayApplyGpo, mayReadGpo, policyAudience, type PolicyAudience } from './gpoSecurity';
import { wmiFilterIdOf, wmiFilterPasses, type GpoWmiFilter } from './gpoWmiFilter';
import type { WmiHost } from '../../WmiClasses';

export interface GpoContainerReader {
  gpLinks(containerDn: string): readonly string[];
  inheritanceBlocked(containerDn: string): boolean;
  readGpo(gpoDn: string): LinkedGpo | null;
  readWmiFilter(filterId: string): GpoWmiFilter | null;
}

export interface LinkedGpo {
  readonly name: string;
  readonly settings: GpoSettings;
  readonly flags: number;
  readonly security: string;
  readonly wmiFilter: string;
}

export interface PolicyTarget {
  readonly computer: PolicyAudience;
  readonly user: PolicyAudience;
  readonly wmi: WmiHost | null;
}

export interface FilteredGpo {
  readonly name: string;
  readonly reason: 'empty' | 'security' | 'disabled' | 'unreadable' | 'wmi';
  readonly wmiFilter?: string;
}

export interface GroupPolicyResult {
  appliedGpoNames: string[];
  appliedUserGpoNames: string[];
  filteredGpos: FilteredGpo[];
  filteredUserGpos: FilteredGpo[];
  settings: GpoSettings;
}

export function containerChain(objectDn: string, rootDn: string): string[] {
  const rdns = objectDn.split(',');
  const rootLength = rootDn.split(',').length;
  const chain: string[] = [];
  for (let length = rootLength; length < rdns.length; length++) {
    chain.push(rdns.slice(rdns.length - length).join(','));
  }
  return chain.length > 0 ? chain : [rootDn];
}

export function mergeGpoSettings(target: GpoSettings, source: GpoSettings): void {
  if (source.accountPolicy !== undefined) target.accountPolicy = { ...target.accountPolicy, ...source.accountPolicy };
  if (source.logonBanner !== undefined) target.logonBanner = source.logonBanner;
  if (source.startupScript !== undefined) target.startupScript = source.startupScript;
  if (source.auditPolicy !== undefined) target.auditPolicy = { ...target.auditPolicy, ...source.auditPolicy };
  if (source.registryPolicy !== undefined) {
    const identity = (e: { key: string; valueName: string }): string => `${normalisedPolicyKey(e.key)}|${e.valueName.toLowerCase()}`;
    const byKey = new Map((target.registryPolicy ?? []).map(e => [identity(e), e]));
    for (const e of source.registryPolicy) byKey.set(identity(e), e);
    target.registryPolicy = Array.from(byKey.values());
  }
}

interface Candidate {
  gpo: LinkedGpo;
  link: ReturnType<typeof decodeGpLink>;
  enforced: boolean;
  order: number;
  level: number;
  sequence: number;
}

const USER_HIVE = /^(HKCU|HKEY_CURRENT_USER)([\\:]|$)/i;

function scopedSettings(settings: GpoSettings, scope: 'computer' | 'user'): GpoSettings {
  if (scope === 'user') {
    const registryPolicy = (settings.registryPolicy ?? []).filter(e => USER_HIVE.test(e.key));
    return registryPolicy.length > 0 ? { registryPolicy } : {};
  }
  const { registryPolicy, ...rest } = settings;
  const machine = (registryPolicy ?? []).filter(e => !USER_HIVE.test(e.key));
  return machine.length > 0 ? { ...rest, registryPolicy: machine } : rest;
}

export function effectiveGpLinks(
  reader: GpoContainerReader, chain: readonly string[],
): Array<{ link: ReturnType<typeof decodeGpLink>; container: string }> {
  return applicationOrder(candidatesOf(reader, chain)).reverse().map(({ link, level }) => ({ link, container: chain[level] }));
}

function candidatesOf(reader: GpoContainerReader, chain: readonly string[]): Candidate[] {
  const blocksFrom = chain.map(container => reader.inheritanceBlocked(container));
  const found: Candidate[] = [];
  chain.forEach((container, level) => {
    reader.gpLinks(container).forEach((raw, index) => {
      const link = decodeGpLink(raw);
      if (!link.linkEnabled) return;
      const blockedBelow = blocksFrom.slice(level + 1).some(Boolean);
      if (blockedBelow && !link.enforced) return;
      const gpo = reader.readGpo(link.gpoDn);
      if (!gpo) return;
      found.push({ gpo, link, enforced: link.enforced, order: link.order, level, sequence: index });
    });
  });
  return found;
}

const ANY_AUTHENTICATED: PolicyTarget = { computer: policyAudience([]), user: policyAudience([]), wmi: null };

function withholding(
  reader: GpoContainerReader, gpo: LinkedGpo, own: GpoSettings, scope: 'computer' | 'user', target: PolicyTarget,
): Omit<FilteredGpo, 'name'> | null {
  if ((gpo.flags & (scope === 'user' ? USER_SETTINGS_DISABLED : COMPUTER_SETTINGS_DISABLED)) !== 0) return { reason: 'disabled' };
  if (scope === 'user' && !mayReadGpo(gpo.security, target.computer)) return { reason: 'unreadable' };
  if (!mayApplyGpo(gpo.security, target[scope])) return { reason: 'security' };
  if (Object.values(own).every(value => value === undefined)) return { reason: 'empty' };
  const filterId = wmiFilterIdOf(gpo.wmiFilter);
  const filter = filterId === null ? null : reader.readWmiFilter(filterId);
  if (filter === null || target.wmi === null) return null;
  return wmiFilterPasses(filter, target.wmi) ? null : { reason: 'wmi', wmiFilter: filter.name };
}

function applicationOrder(candidates: readonly Candidate[]): Candidate[] {
  const byOrderThenSequence = (a: Candidate, b: Candidate): number => b.order - a.order || a.sequence - b.sequence;
  const normal = candidates.filter(c => !c.enforced)
    .sort((a, b) => a.level - b.level || byOrderThenSequence(a, b));
  const enforced = candidates.filter(c => c.enforced)
    .sort((a, b) => b.level - a.level || byOrderThenSequence(a, b));
  return [...normal, ...enforced];
}

/**
 * Local, Site, Domain, OU precedence, once for the computer's OU chain
 * (Computer Configuration: everything but the `HKCU` registry policy) and
 * once for the logged-on user's (User Configuration: the `HKCU` registry
 * policy). A GPO linked at any level of a chain applies, top to bottom, the
 * lowest container winning a conflict; a container that blocks inheritance
 * withholds every non-enforced link from the containers above it; an
 * enforced link applies regardless of a block and wins over every
 * non-enforced one, the highest container's enforced link winning among
 * them; inside one container, link order 1 wins. The two scopes never lend
 * each other a GPO: a GPO the computer chain blocked does not come back
 * through the user's chain.
 */
export function resolveGroupPolicy(
  reader: GpoContainerReader, computerChain: readonly string[], userChain?: readonly string[], target: PolicyTarget = ANY_AUTHENTICATED,
): GroupPolicyResult {
  const settings: GpoSettings = {};
  const applyScope = (scope: 'computer' | 'user', chain: readonly string[]): { applied: string[]; filtered: FilteredGpo[] } => {
    const applied: string[] = [];
    const filtered: FilteredGpo[] = [];
    for (const candidate of applicationOrder(candidatesOf(reader, chain))) {
      const own = scopedSettings(candidate.gpo.settings, scope);
      const withheld = withholding(reader, candidate.gpo, own, scope, target);
      if (withheld !== null) {
        filtered.unshift({ name: candidate.gpo.name, ...withheld });
        continue;
      }
      mergeGpoSettings(settings, own);
      applied.unshift(candidate.gpo.name);
    }
    return { applied, filtered };
  };
  const computer = applyScope('computer', computerChain);
  const user = applyScope('user', userChain ?? []);
  return {
    appliedGpoNames: computer.applied,
    appliedUserGpoNames: user.applied,
    filteredGpos: computer.filtered,
    filteredUserGpos: user.filtered,
    settings,
  };
}

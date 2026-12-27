import { AUTHENTICATED_USERS_SID, EVERYONE_SID } from '../../security/AccessToken';
import { renderDacl, sddlDacl, type SddlAce } from '../../security/Sddl';
import { AD_NULL_GUID, type AdAccessRule } from './AdTypes';
import { objectTypeGuid } from './schema/directoryGuids';

const APPLY_GROUP_POLICY = 'edacfd8f-ffb3-11d1-b41d-00a0c968f939';
const READ_RIGHTS = 'RPLCLORC';
const EDIT_RIGHTS = 'RPWPCCDCLCLORC';
const FULL_RIGHTS = 'RPWPCCDCLCLOLORCWOWDSDDTSW';

const PERMISSION_RANKS = { None: 0, GpoRead: 1, GpoApply: 2, GpoEdit: 3, GpoEditDeleteModifySecurity: 4 } as const;

export type GpoPermissionLevel = keyof typeof PERMISSION_RANKS;
export type GpoPermission = GpoPermissionLevel | 'GpoCustom';

export const GPO_PERMISSION_LEVELS = Object.keys(PERMISSION_RANKS) as readonly GpoPermissionLevel[];

export interface PolicyAudience {
  readonly sids: ReadonlySet<string>;
  readonly denyOnlySids: ReadonlySet<string>;
}

export function policyAudience(memberSids: Iterable<string>, denyOnlySids: Iterable<string> = []): PolicyAudience {
  return { sids: new Set([...memberSids, AUTHENTICATED_USERS_SID, EVERYONE_SID]), denyOnlySids: new Set(denyOnlySids) };
}

const allow = (rights: string, sid: string): SddlAce => ({ type: 'A', flags: 'CI', rights, objectType: '', sid });
const allowApply = (sid: string): SddlAce => ({ type: 'OA', flags: 'CI', rights: 'CR', objectType: APPLY_GROUP_POLICY, sid });

export function defaultGpoSecurity(domainSid: string): string {
  return renderDacl('P', [
    allow(FULL_RIGHTS, `${domainSid}-512`), allow(FULL_RIGHTS, `${domainSid}-519`), allow(FULL_RIGHTS, 'S-1-5-18'),
    allow(READ_RIGHTS, AUTHENTICATED_USERS_SID), allowApply(AUTHENTICATED_USERS_SID), allow(READ_RIGHTS, 'S-1-5-9'),
  ]);
}

function rightsOf(ace: SddlAce): ReadonlySet<string> {
  return new Set(ace.rights.match(/../g) ?? []);
}

type GpoAccess = 'read' | 'apply';

function covers(ace: SddlAce, access: GpoAccess): boolean {
  const rights = rightsOf(ace);
  if (rights.has('GA')) return true;
  if (access === 'read') return rights.has('GR') || (rights.has('RP') && ace.objectType === '');
  return rights.has('CR') && (ace.objectType === '' || ace.objectType === APPLY_GROUP_POLICY);
}

function grants(aces: readonly SddlAce[], audience: PolicyAudience, access: GpoAccess): boolean {
  const denied = aces.some((ace) => ace.type.endsWith('D') && covers(ace, access)
    && (audience.sids.has(ace.sid) || audience.denyOnlySids.has(ace.sid)));
  return !denied && aces.some((ace) => ace.type.endsWith('A') && covers(ace, access) && audience.sids.has(ace.sid));
}

export function mayReadGpo(sddl: string, audience: PolicyAudience): boolean {
  return grants(sddlDacl(sddl) ?? [], audience, 'read');
}

export function mayApplyGpo(sddl: string, audience: PolicyAudience): boolean {
  return mayReadGpo(sddl, audience) && grants(sddlDacl(sddl) ?? [], audience, 'apply');
}

function permissionOf(aces: readonly SddlAce[]): GpoPermission {
  if (aces.some((ace) => ace.type.endsWith('D'))) return 'GpoCustom';
  const rights = new Set(aces.filter((ace) => ace.type === 'A').flatMap((ace) => [...rightsOf(ace)]));
  const applies = aces.some((ace) => covers(ace, 'apply'));
  const has = (...wanted: string[]): boolean => rights.has('GA') || wanted.every((right) => rights.has(right));
  if (applies) return has('RP', 'RC') && !has('WP') ? 'GpoApply' : 'GpoCustom';
  if (has('WP', 'WD', 'WO', 'SD')) return 'GpoEditDeleteModifySecurity';
  if (has('WP', 'CC', 'DC')) return 'GpoEdit';
  return has('RP', 'RC') ? 'GpoRead' : 'GpoCustom';
}

export interface GpoTrustee { readonly sid: string; readonly permission: GpoPermission }

export function gpoTrustees(sddl: string): GpoTrustee[] {
  const aces = sddlDacl(sddl) ?? [];
  return [...new Set(aces.map((ace) => ace.sid))].map((sid) => ({ sid, permission: permissionOf(aces.filter((ace) => ace.sid === sid)) }));
}

const LEVEL_ACES: Readonly<Record<GpoPermissionLevel, (sid: string) => SddlAce[]>> = {
  None: () => [],
  GpoRead: (sid) => [allow(READ_RIGHTS, sid)],
  GpoApply: (sid) => [allow(READ_RIGHTS, sid), allowApply(sid)],
  GpoEdit: (sid) => [allow(EDIT_RIGHTS, sid)],
  GpoEditDeleteModifySecurity: (sid) => [allow(FULL_RIGHTS, sid)],
};

export function withGpoPermission(sddl: string, sid: string, level: GpoPermissionLevel, replace: boolean): string {
  const aces = sddlDacl(sddl) ?? [];
  const current = gpoTrustees(sddl).find((trustee) => trustee.sid === sid)?.permission ?? 'None';
  const kept = current === 'GpoCustom' || PERMISSION_RANKS[current] >= PERMISSION_RANKS[level];
  if (!replace && kept) return sddl;
  return renderDacl('P', [...aces.filter((ace) => ace.sid !== sid), ...LEVEL_ACES[level](sid)]);
}

const RIGHTS_BY_NAME: Readonly<Record<string, string>> = {
  GenericAll: FULL_RIGHTS, GenericRead: READ_RIGHTS, ExtendedRight: 'CR', ReadProperty: 'RP', WriteProperty: 'WP', CreateChild: 'CC',
  DeleteChild: 'DC', ListChildren: 'LC', ListObject: 'LO', ReadControl: 'RC', WriteDacl: 'WD', WriteOwner: 'WO', Delete: 'SD',
  DeleteTree: 'DT', Self: 'SW', GenericWrite: 'RCWPSW', GenericExecute: 'RCLC',
};

const CONTROL_ACCESS = 'CR';

const sortedPairs = (rights: string): string => (rights.match(/../g) ?? []).sort().join('');

function rightsNames(rights: string): string {
  const whole = Object.entries(RIGHTS_BY_NAME).find(([, text]) => sortedPairs(text) === sortedPairs(rights))?.[0];
  if (whole !== undefined) return whole;
  return (rights.match(/../g) ?? []).map((pair) => Object.entries(RIGHTS_BY_NAME).find(([, text]) => text === pair)?.[0] ?? pair).join(', ');
}

export const directoryRightPairs = {
  namesOf: rightsNames,
  pairsOf(names: string): ReadonlySet<string> {
    const wanted = names.split(/,\s*/);
    const pairs = wanted.flatMap((name) => (RIGHTS_BY_NAME[name] ?? '').match(/../g) ?? []);
    return new Set(wanted.includes('GenericAll') ? [...pairs, CONTROL_ACCESS] : pairs);
  },
};

const INHERITANCE_FLAGS: Readonly<Record<string, string>> = {
  All: 'CI', None: '', Descendents: 'CIIO', Children: 'CINPIO', SelfAndChildren: 'CINP',
};

const flagsOf = (inheritanceType: string): string =>
  Object.entries(INHERITANCE_FLAGS).find(([name]) => name.toLowerCase() === inheritanceType.toLowerCase())?.[1] ?? '';
const inheritanceOf = (flags: string): string => {
  const kept = sortedPairs((flags.match(/../g) ?? []).filter((flag) => flag !== 'ID').join(''));
  return Object.entries(INHERITANCE_FLAGS).find(([, text]) => sortedPairs(text) === kept)?.[0] ?? 'None';
};

export function accessRulesOf(sddl: string, nameOf: (sid: string) => string): AdAccessRule[] {
  return (sddlDacl(sddl) ?? []).map((ace) => ({
    identitySam: nameOf(ace.sid), rights: rightsNames(ace.rights), accessControlType: ace.type.endsWith('D') ? 'Deny' : 'Allow',
    objectType: ace.objectType || AD_NULL_GUID, inheritanceType: inheritanceOf(ace.flags), inheritedObjectType: ace.inheritedObjectType || AD_NULL_GUID,
  }));
}

export function describesInSddl(rule: AdAccessRule, sidOf: (name: string) => string | null): boolean {
  return rule.rights.split(/,\s*/).every((name) => RIGHTS_BY_NAME[name] !== undefined) && sidOf(rule.identitySam) !== null;
}

export function securityOfAccessRules(rules: readonly AdAccessRule[], sidOf: (name: string) => string, control = 'P'): string {
  return renderDacl(control, rules.map((rule) => {
    const objectType = objectTypeGuid(rule.objectType);
    const inheritedObjectType = objectTypeGuid(rule.inheritedObjectType);
    return {
      type: `${objectType === '' && inheritedObjectType === '' ? '' : 'O'}${rule.accessControlType === 'Deny' ? 'D' : 'A'}`,
      flags: flagsOf(rule.inheritanceType), objectType, inheritedObjectType,
      rights: rule.rights.split(/,\s*/).map((name) => RIGHTS_BY_NAME[name] ?? '').join(''), sid: sidOf(rule.identitySam),
    };
  }));
}

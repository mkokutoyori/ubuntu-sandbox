import type { SddlAce } from '../../security/Sddl';
import type { AdAccessRule } from './AdTypes';
import { classDacl, CREATOR_OWNER, directoryTrustee, isProtectedPrincipal, PRINCIPAL_SELF, protectedObjectDacl } from './classSecurity';
import { directoryRequester, type DirectoryRequester } from './directoryIdentities';
import { directoryRightPairs } from './gpoSecurity';
import type { DirectoryEntry, DirectoryTree } from './ldap/DirectoryTree';
import { formatDN, parentOf, parseDN, type DistinguishedName } from './ldap/LdapDN';
import { attributeGuids, classGuid, CONTROL_ACCESS_RIGHTS, isKnownObjectType, NO_OBJECT_TYPE, objectTypeGuid } from './schema/directoryGuids';

export interface DirectorySecurityView {
  getTree(): DirectoryTree;
  getAcl(dn: string): AdAccessRule[] | null;
  resolveIdentity(name: string): string;
}

type Right = 'CC' | 'DC' | 'WP' | 'SD' | 'CR' | 'SW' | 'WD';

interface EffectiveAce {
  readonly allow: boolean;
  readonly rights: ReadonlySet<string>;
  readonly objectType: string;
  readonly trustee: string;
}

const SELF_TRUSTEES: ReadonlySet<string> = new Set([PRINCIPAL_SELF.toLowerCase(), 'self', 's-1-5-10']);
const APPLIES_TO_OBJECT: ReadonlySet<string> = new Set(['none', 'all', 'selfandchildren', '']);

const ADMIN_SD_HOLDER = 'CN=AdminSDHolder,CN=System';
const ACCOUNT_CLASSES: ReadonlySet<string> = new Set(['user', 'group']);
const ACCOUNT_CONTAINERS: ReadonlySet<string> = new Set(['users', 'computers']);

const leafName = (name: string): string => name.slice(name.lastIndexOf('\\') + 1).toLowerCase();

function reachesDescendant(inheritanceType: string, distance: number): boolean {
  const type = inheritanceType.toLowerCase();
  return type === 'all' || type === 'descendents' || (distance === 1 && (type === 'selfandchildren' || type === 'children'));
}

function denyFirst(aces: readonly EffectiveAce[]): EffectiveAce[] {
  return [...aces.filter((ace) => !ace.allow), ...aces.filter((ace) => ace.allow)];
}

export function mostSpecificClass(classes: readonly string[]): string {
  return classes[classes.length - 1] ?? 'top';
}

export class DirectoryAccessControl {
  constructor(private readonly view: DirectorySecurityView) {}

  requester(name: string): DirectoryRequester {
    return directoryRequester(this.view.getTree(), this.view.resolveIdentity(name.includes('=') ? name : name.slice(name.lastIndexOf('\\') + 1)));
  }

  mayCreateChild(requester: DirectoryRequester, parent: DistinguishedName, objectClass: string): boolean {
    return this.grants(requester, parent, 'CC', [classGuid(objectClass)]);
  }

  isDeniedCreation(requester: DirectoryRequester, parent: DistinguishedName, objectClass: string): boolean {
    return this.verdict(requester, parent, 'CC', [classGuid(objectClass)]) === 'denied';
  }

  mayWrite(requester: DirectoryRequester, target: DistinguishedName, attribute: string): boolean {
    if (attribute.toLowerCase() === 'ntsecuritydescriptor') return this.grants(requester, target, 'WD', []);
    const guids = attributeGuids(attribute);
    return this.grants(requester, target, 'WP', guids.length === 0 ? [undefined] : guids);
  }

  mayPerformValidatedWrite(requester: DirectoryRequester, target: DistinguishedName, attribute: string): boolean {
    return this.grants(requester, target, 'SW', attributeGuids(attribute).slice(0, 1));
  }

  holdsControlRight(requester: DirectoryRequester, target: DistinguishedName, right: keyof typeof CONTROL_ACCESS_RIGHTS): boolean {
    return this.grants(requester, target, 'CR', [CONTROL_ACCESS_RIGHTS[right]]);
  }

  mayDelete(requester: DirectoryRequester, target: DistinguishedName): boolean {
    if (this.grants(requester, target, 'SD', [])) return true;
    const parent = parentOf(target);
    return parent !== null && target.length > this.rootLength() && this.grants(requester, parent, 'DC', [this.classGuidAt(target)]);
  }

  creatorRules(objectClass: string, creator: string): AdAccessRule[] {
    return classDacl(objectClass).filter((ace) => ace.sid === CREATOR_OWNER).map((ace) => ({
      identitySam: creator, rights: directoryRightPairs.namesOf(ace.rights), accessControlType: 'Allow', objectType: ace.objectType || 'All',
      inheritanceType: 'None', inheritedObjectType: 'All',
    }));
  }

  private grants(requester: DirectoryRequester, target: DistinguishedName, right: Right, objectTypes: ReadonlyArray<string | undefined>): boolean {
    return this.verdict(requester, target, right, objectTypes) === 'granted';
  }

  private verdict(
    requester: DirectoryRequester, target: DistinguishedName, right: Right, objectTypes: ReadonlyArray<string | undefined>,
  ): 'granted' | 'denied' | 'silent' {
    const entry = this.view.getTree().getByDn(target);
    if (entry === null) return 'silent';
    const isSelf = (entry.attributes.get('samaccountname')?.[0] ?? '').toLowerCase() === requester.sam.toLowerCase();
    const undecidable = objectTypes.includes(undefined);
    for (const ace of this.dacl(entry)) {
      if (!ace.rights.has(right) || !this.names(requester, ace.trustee, isSelf)) continue;
      const matches = ace.objectType === NO_OBJECT_TYPE || objectTypes.includes(ace.objectType);
      if (matches && ace.allow) return 'granted';
      if (!ace.allow && (matches || (undecidable && !isKnownObjectType(ace.objectType)))) return 'denied';
    }
    return 'silent';
  }

  private names(requester: DirectoryRequester, trustee: string, isSelf: boolean): boolean {
    const name = leafName(trustee);
    return requester.names.has(name) || requester.sids.has(trustee) || (isSelf && SELF_TRUSTEES.has(name))
      || name === 'everyone' || name === 'authenticated users';
  }

  private dacl(entry: DirectoryEntry): EffectiveAce[] {
    const objectClass = mostSpecificClass(entry.attributes.get('objectclass') ?? []);
    const guid = classGuid(objectClass);
    const own = this.rulesAt(entry.dn);
    if (objectClass.toLowerCase() === 'grouppolicycontainer') return denyFirst(own.map((rule) => this.ruleAce(rule)));
    if (this.isProtected(entry, objectClass)) {
      const refusals = own.filter((rule) => rule.accessControlType === 'Deny');
      const holder = this.rulesAt([...parseDN(ADMIN_SD_HOLDER), ...this.view.getTree().getRootDn()]);
      return denyFirst([...[...refusals, ...holder].map((rule) => this.ruleAce(rule)), ...protectedObjectDacl().map((ace) => this.classAce(ace))]);
    }
    const explicit = own.filter((rule) => APPLIES_TO_OBJECT.has(rule.inheritanceType.toLowerCase()) && this.appliesToClass(rule, guid));
    const layers = [denyFirst([...explicit.map((rule) => this.ruleAce(rule)), ...classDacl(this.descriptorClass(entry.dn, objectClass)).map((ace) => this.classAce(ace))])];
    for (let level = parentOf(entry.dn), distance = 1; level !== null && level.length >= this.rootLength(); level = parentOf(level), distance++) {
      const inherited = this.rulesAt(level).filter((rule) => reachesDescendant(rule.inheritanceType, distance) && this.appliesToClass(rule, guid));
      layers.push(denyFirst([...inherited.map((rule) => this.ruleAce(rule)), ...this.inheritableClassAces(level)]));
    }
    return layers.flat();
  }

  private isProtected(entry: DirectoryEntry, objectClass: string): boolean {
    const sam = entry.attributes.get('samaccountname')?.[0];
    return sam !== undefined && ACCOUNT_CLASSES.has(objectClass.toLowerCase()) && isProtectedPrincipal(directoryRequester(this.view.getTree(), sam).names);
  }

  private descriptorClass(dn: DistinguishedName, objectClass: string): string {
    const holdsAccounts = dn.length === this.rootLength() + 1 && ACCOUNT_CONTAINERS.has(dn[0][0].value.toLowerCase());
    return holdsAccounts ? 'organizationalUnit' : objectClass;
  }

  private inheritableClassAces(level: DistinguishedName): EffectiveAce[] {
    const classes = this.view.getTree().getByDn(level)?.attributes.get('objectclass') ?? [];
    return classDacl(mostSpecificClass(classes)).filter((ace) => ace.flags.includes('CI')).map((ace) => this.classAce(ace));
  }

  private appliesToClass(rule: AdAccessRule, guid: string | undefined): boolean {
    const wanted = objectTypeGuid(rule.inheritedObjectType);
    return wanted === NO_OBJECT_TYPE || wanted === guid;
  }

  private ruleAce(rule: AdAccessRule): EffectiveAce {
    return {
      allow: rule.accessControlType === 'Allow', rights: directoryRightPairs.pairsOf(rule.rights),
      objectType: objectTypeGuid(rule.objectType), trustee: rule.identitySam,
    };
  }

  private classAce(ace: SddlAce): EffectiveAce {
    return {
      allow: ace.type.endsWith('A'), rights: new Set(ace.rights.match(/../g) ?? []),
      objectType: objectTypeGuid(ace.objectType), trustee: directoryTrustee(ace.sid),
    };
  }

  private rulesAt(dn: DistinguishedName): readonly AdAccessRule[] {
    if (this.view.getTree().getByDn(dn) === null) return [];
    return this.view.getAcl(formatDN(dn)) ?? [];
  }

  private classGuidAt(dn: DistinguishedName): string | undefined {
    return classGuid(mostSpecificClass(this.view.getTree().getByDn(dn)?.attributes.get('objectclass') ?? []));
  }

  private rootLength(): number {
    return this.view.getTree().getRootDn().length;
  }
}

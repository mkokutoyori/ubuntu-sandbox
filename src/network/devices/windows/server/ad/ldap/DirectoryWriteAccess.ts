import { USER_ACCOUNT_CONTROL, fileTimeValue } from '../adUser';
import { mostSpecificClass, type DirectoryAccessControl } from '../DirectoryAccessControl';
import { sddlDacl, sddlOwner } from '../../../security/Sddl';
import type { DirectoryRequester } from '../directoryIdentities';
import { isDeletedEntry, type DirectoryTree, type Modification } from './DirectoryTree';
import { dnEquals, parentOf, parseDN, type DistinguishedName } from './LdapDN';
import {
  ERROR_DS_ATTRIBUTE_OWNED_BY_SAM, ERROR_DS_ILLEGAL_MOD_OPERATION, ERROR_DS_INSUFF_ACCESS_RIGHTS, ERROR_DS_MACHINE_ACCOUNT_QUOTA_EXCEEDED,
  ERROR_INVALID_OWNER, ERROR_INVALID_PARAMETER_CODE, ERROR_INVALID_PASSWORD, ERROR_INVALID_SECURITY_DESCR, win32LdapResult,
} from './ldapDiagnostic';
import { LdapResultCode, type LdapResult } from './LdapMessage';

export type WriteDecision<T> = { readonly refusal: LdapResult } | { readonly admitted: T; readonly written?: () => void };

export interface ObjectCreation {
  readonly owner?: string;
  readonly creator?: string;
}

export interface DirectoryWriteHost {
  readonly tree: DirectoryTree;
  readonly access: DirectoryAccessControl;
  now(): Date;
  holdsPrivilege(privilege: string, sids: ReadonlySet<string>): boolean;
  delegatedAttribute(subject: string, dn: DistinguishedName, attribute: string): number | null;
  completeCreation(dn: DistinguishedName, creation: ObjectCreation): void;
  securityDescriptor(dn: DistinguishedName): string;
  writeSecurityDescriptor(dn: DistinguishedName, descriptor: string): void;
}

const PASSWORD_ATTRIBUTES: ReadonlySet<string> = new Set(['userpassword', 'unicodepwd']);
const VALIDATED_ATTRIBUTES: ReadonlySet<string> = new Set(['dnshostname', 'serviceprincipalname']);
const OWNED_BY_SAM: ReadonlySet<string> = new Set([
  'badpasswordtime', 'badpwdcount', 'dbcspwd', 'iscriticalsystemobject', 'lastlogoff', 'lastlogon', 'lastlogontimestamp', 'lmpwdhistory',
  'logoncount', 'memberof', 'msds-user-account-control-computed', 'ntpwdhistory', 'objectsid', 'rid', 'samaccounttype', 'supplementalcredentials',
]);
const SAM_CLASSES: ReadonlySet<string> = new Set(['user', 'group']);
const SECURITY_DESCRIPTOR = 'ntsecuritydescriptor';
const DEFAULT_MACHINE_ACCOUNT_QUOTA = 10;
const CREATOR_SID_ATTRIBUTE = 'mS-DS-CreatorSID';
const ADMINISTRATIVE_OWNERS: readonly string[] = ['domain admins', 'enterprise admins', 'administrators'];
const CONFIGURATION_OWNERS: readonly string[] = ['enterprise admins', 'domain admins', 'administrators'];
const CONFIGURATION_PARTITION = 'configuration';

const insufficientRights = (): LdapResult => win32LdapResult(LdapResultCode.insufficientAccessRights, ERROR_DS_INSUFF_ACCESS_RIGHTS);
const ownedBySam = (): LdapResult => win32LdapResult(LdapResultCode.unwillingToPerform, ERROR_DS_ATTRIBUTE_OWNED_BY_SAM);
const daclText = (descriptor: string): string => descriptor.slice(Math.max(0, descriptor.indexOf('D:')));
const attributeName = (description: string): string => description.split(';')[0].toLowerCase();

export class DirectoryWriteAccess {
  constructor(private readonly host: DirectoryWriteHost) {}

  admitAdd(subject: string, dn: DistinguishedName, attributes: Record<string, string[]>): WriteDecision<Record<string, string[]>> {
    const parent = parentOf(dn);
    if (parent === null || this.host.tree.getByDn(parent) === null) return { admitted: attributes };
    const requester = this.host.access.requester(subject);
    const classes = Object.entries(attributes).find(([name]) => name.toLowerCase() === 'objectclass')?.[1] ?? [];
    const objectClass = mostSpecificClass(classes);
    if (this.isSamObject(classes) && Object.keys(attributes).some((name) => OWNED_BY_SAM.has(name.toLowerCase()))) return { refusal: ownedBySam() };
    if (this.host.access.mayCreateChild(requester, parent, objectClass)) {
      return { admitted: attributes, written: () => this.host.completeCreation(dn, this.creationBy(requester, dn)) };
    }
    const joins = objectClass.toLowerCase() === 'computer' && !this.host.access.isDeniedCreation(requester, parent, objectClass)
      && this.host.holdsPrivilege('SeMachineAccountPrivilege', requester.sids);
    const creatorSid = this.sidOf(requester);
    if (!joins || creatorSid === undefined) return { refusal: insufficientRights() };
    if (this.machinesCreatedBy(creatorSid) >= this.machineAccountQuota()) {
      return { refusal: win32LdapResult(LdapResultCode.unwillingToPerform, ERROR_DS_MACHINE_ACCOUNT_QUOTA_EXCEEDED) };
    }
    return { admitted: { ...attributes, [CREATOR_SID_ATTRIBUTE]: [creatorSid] }, written: () => this.host.completeCreation(dn, {}) };
  }

  admitModify(subject: string, dn: DistinguishedName, changes: readonly Modification[]): WriteDecision<Modification[]> {
    const entry = this.host.tree.getByDn(dn);
    if (entry === null) return { admitted: [...changes] };
    const requester = this.host.access.requester(subject);
    const samObject = this.isSamObject(entry.attributes.get('objectclass') ?? []);
    for (const change of changes) {
      const attribute = attributeName(change.type);
      if (samObject && OWNED_BY_SAM.has(attribute)) return { refusal: ownedBySam() };
      const delegated = this.host.delegatedAttribute(subject, dn, change.type);
      if (delegated !== null && delegated !== LdapResultCode.success) return { refusal: win32LdapResult(delegated, ERROR_DS_INSUFF_ACCESS_RIGHTS) };
      if (attribute === SECURITY_DESCRIPTOR) {
        const refusal = this.securityRefusal(requester, dn, change.values[0] ?? '');
        if (refusal !== null) return { refusal };
        continue;
      }
      const allowed = delegated === LdapResultCode.success || (PASSWORD_ATTRIBUTES.has(attribute)
        ? this.mayChangePassword(requester, dn, attribute, changes)
        : this.mayWriteValue(requester, dn, attribute, change));
      if (!allowed) return { refusal: insufficientRights() };
    }
    const mistake = this.passwordMistake(entry.attributes, changes) ?? this.pwdLastSetMistake(changes);
    if (mistake !== null) return { refusal: mistake };
    return this.withSecurity(dn, changes);
  }

  private securityRefusal(requester: DirectoryRequester, dn: DistinguishedName, descriptor: string): LdapResult | null {
    const current = this.host.securityDescriptor(dn);
    const owner = sddlOwner(descriptor);
    const changesOwner = owner !== null && owner !== sddlOwner(current);
    const changesRules = daclText(descriptor) !== daclText(current);
    if (changesRules && !this.host.access.mayWrite(requester, dn, SECURITY_DESCRIPTOR)) return insufficientRights();
    if (!changesOwner) return null;
    const mayTake = this.host.access.mayTakeOwnership(requester, dn) || this.host.holdsPrivilege('SeTakeOwnershipPrivilege', requester.sids);
    if (!mayTake) return insufficientRights();
    const assignable = requester.sids.has(owner) || this.host.holdsPrivilege('SeRestorePrivilege', requester.sids);
    return assignable ? null : win32LdapResult(LdapResultCode.constraintViolation, ERROR_INVALID_OWNER);
  }

  private withSecurity(dn: DistinguishedName, changes: readonly Modification[]): WriteDecision<Modification[]> {
    const isSecurity = (change: Modification): boolean => attributeName(change.type) === SECURITY_DESCRIPTOR;
    const descriptor = changes.filter(isSecurity).at(-1);
    const admitted = this.withTriggers(changes.filter((change) => !isSecurity(change)));
    if (descriptor === undefined) return { admitted };
    const [value = ''] = descriptor.values;
    if (descriptor.op !== 'replace' || sddlDacl(value) === null) {
      return { refusal: win32LdapResult(LdapResultCode.unwillingToPerform, ERROR_INVALID_SECURITY_DESCR) };
    }
    return { admitted, written: () => this.host.writeSecurityDescriptor(dn, value) };
  }

  admitDelete(subject: string, dn: DistinguishedName): LdapResult | null {
    const entry = this.host.tree.getByDn(dn);
    if (entry === null) return null;
    const requester = this.host.access.requester(subject);
    const allowed = this.host.access.mayDelete(requester, dn) && (!isDeletedEntry(entry) || this.mayReanimate(requester));
    return allowed ? null : insufficientRights();
  }

  admitUndelete(subject: string, dn: DistinguishedName, target: DistinguishedName): LdapResult | null {
    const entry = this.host.tree.getByDn(dn);
    const parent = parentOf(target);
    if (entry === null || parent === null || this.host.tree.getByDn(parent) === null) return null;
    const requester = this.host.access.requester(subject);
    if ((entry.attributes.get('objectsid') ?? []).some((sid) => requester.sids.has(sid))) {
      return win32LdapResult(LdapResultCode.unwillingToPerform, ERROR_DS_ILLEGAL_MOD_OPERATION);
    }
    const objectClass = mostSpecificClass(entry.attributes.get('objectclass') ?? []);
    const allowed = this.mayReanimate(requester) && this.host.access.mayWrite(requester, dn, 'name')
      && this.host.access.mayCreateChild(requester, parent, objectClass);
    return allowed ? null : insufficientRights();
  }

  private mayReanimate(requester: DirectoryRequester): boolean {
    return this.host.access.holdsControlRight(requester, this.host.tree.getRootDn(), 'reanimate-tombstones');
  }

  admitRename(subject: string, dn: DistinguishedName, newSuperior: DistinguishedName | undefined): LdapResult | null {
    const entry = this.host.tree.getByDn(dn);
    if (entry === null || (newSuperior !== undefined && this.host.tree.getByDn(newSuperior) === null)) return null;
    const requester = this.host.access.requester(subject);
    const parent = parentOf(dn);
    const moves = newSuperior !== undefined && (parent === null || !dnEquals(parent, newSuperior));
    const objectClass = mostSpecificClass(entry.attributes.get('objectclass') ?? []);
    const allowed = this.host.access.mayWrite(requester, dn, 'name')
      && (!moves || (this.host.access.mayCreateChild(requester, newSuperior, objectClass) && this.host.access.mayDelete(requester, dn)));
    return allowed ? null : insufficientRights();
  }

  private mayWriteValue(requester: DirectoryRequester, dn: DistinguishedName, attribute: string, change: Modification): boolean {
    if (attribute === 'msds-allowedtodelegateto' && !this.mayEnableDelegation(requester)) return false;
    if (attribute === 'useraccountcontrol' && !this.mayGainAccountControl(requester, dn, Number(change.values[0] ?? 0))) return false;
    if (this.host.access.mayWrite(requester, dn, attribute)) return true;
    if (attribute === 'member') {
      return change.op !== 'replace' && change.values.length > 0 && change.values.every((value) => this.isRequester(requester, value))
        && this.host.access.mayPerformValidatedWrite(requester, dn, attribute);
    }
    return VALIDATED_ATTRIBUTES.has(attribute) && this.host.access.mayPerformValidatedWrite(requester, dn, attribute)
      && this.namesTheComputer(dn, attribute, change);
  }

  private mayGainAccountControl(requester: DirectoryRequester, dn: DistinguishedName, wanted: number): boolean {
    const current = Number(this.host.tree.getByDn(dn)?.attributes.get('useraccountcontrol')?.[0] ?? 0);
    const gained = wanted & ~current;
    if ((gained & USER_ACCOUNT_CONTROL.TRUSTED_FOR_DELEGATION) !== 0 && !this.mayEnableDelegation(requester)) return false;
    return (gained & USER_ACCOUNT_CONTROL.SERVER_TRUST_ACCOUNT) === 0
      || this.host.access.holdsControlRight(requester, this.host.tree.getRootDn(), 'ds-install-replica');
  }

  private mayEnableDelegation(requester: DirectoryRequester): boolean {
    return this.host.holdsPrivilege('SeEnableDelegationPrivilege', requester.sids);
  }

  private mayChangePassword(requester: DirectoryRequester, dn: DistinguishedName, attribute: string, changes: readonly Modification[]): boolean {
    const right = this.replacesKnownPassword(attribute, changes) ? 'user-change-password' : 'user-force-change-password';
    return this.host.access.holdsControlRight(requester, dn, right);
  }

  private replacesKnownPassword(attribute: string, changes: readonly Modification[]): boolean {
    return changes.some((change) => attributeName(change.type) === attribute && change.op === 'delete' && change.values.length > 0);
  }

  private passwordMistake(attributes: ReadonlyMap<string, readonly string[]>, changes: readonly Modification[]): LdapResult | null {
    const removed = changes.find((change) => PASSWORD_ATTRIBUTES.has(attributeName(change.type)) && change.op === 'delete' && change.values.length > 0);
    if (removed === undefined || attributes.get('userpassword')?.[0] === removed.values[0]) return null;
    return win32LdapResult(LdapResultCode.constraintViolation, ERROR_INVALID_PASSWORD);
  }

  private pwdLastSetMistake(changes: readonly Modification[]): LdapResult | null {
    const written = changes.filter((change) => attributeName(change.type) === 'pwdlastset');
    const legal = written.every((change) => change.op === 'replace' && (change.values[0] === '0' || change.values[0] === '-1'));
    return legal ? null : win32LdapResult(LdapResultCode.constraintViolation, ERROR_INVALID_PARAMETER_CODE);
  }

  private withTriggers(changes: readonly Modification[]): Modification[] {
    const now = (): Modification => ({ op: 'replace', type: 'pwdLastSet', values: [fileTimeValue(this.host.now())] });
    const written = new Set(changes.map((change) => attributeName(change.type)));
    const applied = changes.map((change) => (attributeName(change.type) === 'pwdlastset' && change.values[0] === '-1' ? now() : change));
    const setsPassword = [...PASSWORD_ATTRIBUTES].some((attribute) => written.has(attribute)) && !written.has('pwdlastset');
    const unlocks = changes.some((change) => attributeName(change.type) === 'lockouttime' && change.values[0] === '0');
    return [
      ...applied, ...(setsPassword ? [now()] : []),
      ...(unlocks ? [{ op: 'replace' as const, type: 'badPwdCount', values: ['0'] }] : []),
    ];
  }

  private namesTheComputer(dn: DistinguishedName, attribute: string, change: Modification): boolean {
    const attributes = this.host.tree.getByDn(dn)?.attributes;
    const name = (attributes?.get('samaccountname')?.[0] ?? '').replace(/\$$/, '').toLowerCase();
    const domain = this.host.tree.getRootDn().map((rdn) => rdn[0].value).join('.').toLowerCase();
    if (attribute === 'dnshostname') return change.values.every((value) => value.toLowerCase() === `${name}.${domain}`);
    const hosts = new Set([name, attributes?.get('dnshostname')?.[0]?.toLowerCase() ?? `${name}.${domain}`]);
    return change.values.every((spn) => spn.split('/').length === 2 && hosts.has(spn.split('/')[1].toLowerCase()));
  }

  private isRequester(requester: DirectoryRequester, memberDn: string): boolean {
    return (this.host.tree.getByDn(parseDN(memberDn))?.attributes.get('samaccountname')?.[0] ?? '').toLowerCase() === requester.sam.toLowerCase();
  }

  private isSamObject(classes: readonly string[]): boolean {
    return classes.some((name) => SAM_CLASSES.has(name.toLowerCase()));
  }

  private creationBy(requester: DirectoryRequester, dn: DistinguishedName): ObjectCreation {
    const inConfiguration = dn.some((rdn) => rdn[0].value.toLowerCase() === CONFIGURATION_PARTITION);
    const group = (inConfiguration ? CONFIGURATION_OWNERS : ADMINISTRATIVE_OWNERS).find((name) => requester.names.has(name));
    return group === undefined ? { owner: this.sidOf(requester), creator: requester.sam } : { owner: this.sidNamed(group) };
  }

  private sidOf(requester: DirectoryRequester): string | undefined {
    return this.sidNamed(requester.sam);
  }

  private sidNamed(sam: string): string | undefined {
    const [entry] = this.host.tree.search(this.host.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam });
    return entry?.attributes.get('objectsid')?.[0];
  }

  private machinesCreatedBy(sid: string): number {
    return this.host.tree.search(this.host.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: CREATOR_SID_ATTRIBUTE, value: sid }).length;
  }

  private machineAccountQuota(): number {
    const stored = this.host.tree.getByDn(this.host.tree.getRootDn())?.attributes.get('ms-ds-machineaccountquota')?.[0];
    return stored === undefined ? DEFAULT_MACHINE_ACCOUNT_QUOTA : Number(stored);
  }
}

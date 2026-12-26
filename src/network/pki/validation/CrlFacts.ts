import { bytesToHex } from '@/crypto/encoding';
import type { CertificateRevocationList } from '../CertificateRevocationList';
import { children, integerValue, parseDer, TAG, type DerNode } from '../der/Asn1';
import { crlEntryNodes, crlExtensionNodes, crlIssuerNode, type CrlEntryNode } from '../der/CrlDer';
import { OID } from '../der/X509Der';
import {
  ALL_REASONS, authorityKeyFacts, canonicalName, directoryNames, EXTENSION_OID, flagBits, pointName, type AuthorityKeyFacts, type CertificateFacts, type PointName,
} from './CertificateFacts';

const REMOVE_FROM_CRL = 8;
const SUPPORTED_CRITICAL: ReadonlySet<string> = new Set([EXTENSION_OID.issuingDistributionPoint, OID.authorityKeyIdentifier, OID.deltaCrlIndicator]);

export interface IssuingPoint {
  readonly name: PointName | null;
  readonly onlyUser: boolean;
  readonly onlyAuthority: boolean;
  readonly onlyAttribute: boolean;
  readonly indirect: boolean;
  readonly someReasons: boolean;
  readonly reasons: number;
  readonly invalid: boolean;
}

interface RevocationEntry {
  readonly serial: string;
  readonly removed: boolean;
  readonly issuers: readonly string[] | null;
}

export interface CrlFacts {
  readonly list: CertificateRevocationList;
  readonly issuer: string;
  readonly authorityKey: AuthorityKeyFacts | null;
  readonly point: IssuingPoint | null;
  readonly number: bigint | null;
  readonly baseNumber: bigint | null;
  readonly unhandledCritical: boolean;
  readonly freshestCrl: boolean;
  readonly entries: ReadonlyMap<string, readonly RevocationEntry[]>;
  readonly rawExtension: (oid: string) => string | null | 'several';
}

function issuingPoint(value: DerNode, issuer: DerNode): IssuingPoint {
  const fields = children(value);
  const field = (number: number): DerNode | undefined => fields.find((node) => (node.tag & 0x1f) === number);
  const flag = (number: number): boolean => (field(number)?.content[0] ?? 0) !== 0;
  const [name, reasons] = [field(0), field(3)];
  const [onlyUser, onlyAuthority, onlyAttribute] = [flag(1), flag(2), flag(5)];
  return {
    name: name === undefined ? null : pointName(children(name)[0], issuer), onlyUser, onlyAuthority, onlyAttribute, indirect: flag(4),
    someReasons: reasons !== undefined, reasons: reasons === undefined ? ALL_REASONS : flagBits(reasons.content.slice(1)) & ALL_REASONS,
    invalid: [onlyUser, onlyAuthority, onlyAttribute].filter(Boolean).length > 1,
  };
}

function entriesOf(nodes: readonly CrlEntryNode[]): { readonly entries: Map<string, RevocationEntry[]>; readonly critical: boolean } {
  const entries = new Map<string, RevocationEntry[]>();
  let issuers: readonly string[] | null = null;
  let critical = false;
  for (const { serial, extensions } of nodes) {
    const value = (oid: string): DerNode | null => {
      const found = extensions.find((node) => node.oid === oid);
      return found === undefined ? null : parseDer(found.value);
    };
    const named = value(EXTENSION_OID.certificateIssuer);
    if (named !== null) issuers = directoryNames(children(named)).map(canonicalName);
    if (extensions.some((node) => node.critical && node.oid !== EXTENSION_OID.certificateIssuer)) critical = true;
    const key = integerValue({ tag: TAG.INTEGER, content: serial, raw: serial }).toString(16);
    entries.set(key, [...(entries.get(key) ?? []), { serial: key, removed: value(OID.reasonCode)?.content[0] === REMOVE_FROM_CRL, issuers }]);
  }
  return { entries, critical };
}

const CACHE = new WeakMap<CertificateRevocationList, CrlFacts>();

export function crlFactsOf(list: CertificateRevocationList): CrlFacts {
  const known = CACHE.get(list);
  if (known !== undefined) return known;
  const nodes = crlExtensionNodes(list);
  const issuerNode = crlIssuerNode(list);
  const read = <T>(oid: string, decode: (value: DerNode) => T): T | null => {
    const found = nodes.find((node) => node.oid === oid);
    if (found === undefined) return null;
    try { return decode(parseDer(found.value)); } catch { return null; }
  };
  const { entries, critical } = entriesOf(crlEntryNodes(list));
  const facts: CrlFacts = {
    list, issuer: canonicalName(issuerNode), authorityKey: read(OID.authorityKeyIdentifier, authorityKeyFacts),
    point: read(EXTENSION_OID.issuingDistributionPoint, (value) => issuingPoint(value, issuerNode)),
    number: read(OID.crlNumber, integerValue), baseNumber: read(OID.deltaCrlIndicator, integerValue),
    unhandledCritical: critical || nodes.some((node) => node.critical && !SUPPORTED_CRITICAL.has(node.oid)),
    freshestCrl: nodes.some((node) => node.oid === EXTENSION_OID.freshestCrl), entries,
    rawExtension: (oid) => {
      const found = nodes.filter((node) => node.oid === oid);
      return found.length === 0 ? null : found.length > 1 ? 'several' : bytesToHex(found[0].value);
    },
  };
  CACHE.set(list, facts);
  return facts;
}

export type ListedStatus = 'absent' | 'revoked' | 'removed';

export function listedStatus(facts: CrlFacts, certificate: CertificateFacts): ListedStatus {
  for (const { removed, issuers } of facts.entries.get(certificate.serial) ?? []) {
    if (issuers === null ? certificate.issuer === facts.issuer : issuers.includes(certificate.issuer)) return removed ? 'removed' : 'revoked';
  }
  return 'absent';
}

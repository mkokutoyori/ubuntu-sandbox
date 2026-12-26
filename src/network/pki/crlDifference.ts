import { bytesToHex } from '@/crypto/encoding';
import { CertificateRevocationList } from './CertificateRevocationList';
import { PkiKeyPair, publicKeyOf, type PkiPrivateKey, type PkiSignatureAlgorithm } from './PkiKeyPair';
import { children, contextTag, der, parseDer, TAG, type DerNode } from './der/Asn1';
import { decodeCrl, tbsBytesOfCrl } from './der/CrlDer';
import { algorithmIdentifier, extension, OID, signatureToDer } from './der/X509Der';
import { EXTENSION_OID } from './validation/CertificateFacts';
import { crlFactsOf } from './validation/CrlFacts';

export type CrlDifferenceProblem =
  | 'already-delta' | 'no-number' | 'issuer-mismatch' | 'authority-key-mismatch' | 'distribution-point-mismatch' | 'not-newer' | 'verify-failure';

function problemBetween(base: CertificateRevocationList, newer: CertificateRevocationList, key: PkiPrivateKey): CrlDifferenceProblem | null {
  const [older, latest] = [crlFactsOf(base), crlFactsOf(newer)];
  const differs = (oid: string): boolean => {
    const [left, right] = [older.rawExtension(oid), latest.rawExtension(oid)];
    return left === 'several' || right === 'several' || left !== right;
  };
  if (older.baseNumber !== null || latest.baseNumber !== null) return 'already-delta';
  if (older.number === null || latest.number === null) return 'no-number';
  if (older.issuer !== latest.issuer) return 'issuer-mismatch';
  if (differs(OID.authorityKeyIdentifier)) return 'authority-key-mismatch';
  if (differs(EXTENSION_OID.issuingDistributionPoint)) return 'distribution-point-mismatch';
  if (latest.number <= older.number) return 'not-newer';
  const signer = publicKeyOf(key);
  return base.isValidSignature(signer) && newer.isValidSignature(signer) ? null : 'verify-failure';
}

interface ListFields {
  readonly issuer: DerNode;
  readonly dates: readonly DerNode[];
  readonly entries: readonly DerNode[];
  readonly extensions: readonly DerNode[];
}

function fieldsOf(list: CertificateRevocationList): ListFields {
  const fields = children(parseDer(tbsBytesOfCrl(list)));
  const start = fields[0].tag === TAG.INTEGER ? 2 : 1;
  const rest = fields.slice(start + 1);
  const dates = rest.filter(({ tag }) => tag === TAG.UTC_TIME || tag === TAG.GENERALIZED_TIME);
  const entries = rest.find(({ tag }) => tag === TAG.SEQUENCE);
  const extensions = rest.find(({ tag }) => tag === contextTag(0, true));
  return {
    issuer: fields[start], dates, entries: entries === undefined ? [] : children(entries),
    extensions: extensions === undefined ? [] : children(children(extensions)[0]),
  };
}

const serialOf = (entry: DerNode): string => bytesToHex(children(entry)[0].content);

export function crlDifference(
  base: CertificateRevocationList, newer: CertificateRevocationList, key: PkiPrivateKey, algorithm: PkiSignatureAlgorithm,
): CertificateRevocationList | CrlDifferenceProblem {
  const problem = problemBetween(base, newer, key);
  if (problem !== null) return problem;
  const latest = fieldsOf(newer);
  const known = new Set(fieldsOf(base).entries.map(serialOf));
  const added = latest.entries.filter((entry) => !known.has(serialOf(entry)));
  const indicator = extension(OID.deltaCrlIndicator, true, der.integer(crlFactsOf(base).number!));
  const tbs = der.sequence(
    der.integer(1n), algorithmIdentifier(algorithm), latest.issuer.raw, ...latest.dates.map(({ raw }) => raw),
    ...(added.length === 0 ? [] : [der.sequence(...added.map(({ raw }) => raw))]),
    der.explicit(0, der.sequence(indicator, ...latest.extensions.map(({ raw }) => raw))),
  );
  const signature = signatureToDer(algorithm, PkiKeyPair.sign(key, tbs, algorithm));
  const decoded = decodeCrl(der.sequence(tbs, algorithmIdentifier(algorithm), der.bitString(signature)));
  return CertificateRevocationList.fromParsed(decoded.fields, decoded.signature, decoded.tbs);
}

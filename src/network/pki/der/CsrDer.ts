import { PkiKeyPair } from '../PkiKeyPair';
import type { CertificateRequest, RequestAttribute } from '../pem';
import {
  der, children, contextTag, expectTag, oidValue, parseDer, bitStringBytes, integerValue, stringValue, TAG, type DerNode,
} from './Asn1';
import { encodeName, decodeName } from './DistinguishedName';
import {
  OID, encodeSubjectPublicKeyInfo, decodeSubjectPublicKeyInfo, encodeExtensionSequence, decodeExtensionSequence,
  algorithmIdentifier, algorithmFrom, signatureToDer, signatureFromDer,
  extensionNodes, type ExtensionNode,
} from './X509Der';
import { concatBytes } from '@/crypto/encoding';

type RequestFields = Pick<CertificateRequest, 'subject' | 'publicKey' | 'extensions' | 'attributes'>;

export const REQUEST_ATTRIBUTE_OIDS: Readonly<Record<string, string>> = {
  challengePassword: '1.2.840.113549.1.9.7',
  unstructuredName: '1.2.840.113549.1.9.2',
};

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

const RECEIVED_INFO = new WeakMap<object, Uint8Array>();

export function encodeCertificationRequestInfo(fields: RequestFields): Uint8Array {
  const extensions = fields.extensions ? encodeExtensionSequence(fields.extensions) : null;
  const typed = (fields.attributes ?? []).map(({ type, value }) => der.sequence(
    der.oid(REQUEST_ATTRIBUTE_OIDS[type] ?? type), der.set(der.utf8String(value)),
  ));
  const attributes = [...typed, ...(extensions ? [der.sequence(der.oid(OID.extensionRequest), der.set(extensions))] : [])];
  return der.sequence(
    der.integer(0n),
    encodeName(fields.subject),
    encodeSubjectPublicKeyInfo(fields.publicKey),
    der.implicit(0, concatBytes(attributes.sort(compareBytes)), true),
  );
}

export function certificationRequestInfoOf(csr: RequestFields): Uint8Array {
  return RECEIVED_INFO.get(csr) ?? encodeCertificationRequestInfo(csr);
}

export function encodeCertificateRequest(csr: CertificateRequest): Uint8Array {
  return der.sequence(
    certificationRequestInfoOf(csr),
    algorithmIdentifier(csr.signatureAlgorithm),
    der.bitString(signatureToDer(csr.signatureAlgorithm, csr.signature)),
  );
}

export function decodeCertificateRequest(bytes: Uint8Array): CertificateRequest {
  const outer = expectTag(parseDer(bytes), TAG.SEQUENCE, 'CertificationRequest');
  const [info, algorithm, signatureNode] = children(outer);
  const [version, subject, spki, attributes] = children(info);
  if (integerValue(version) !== 0n) throw new Error('unsupported CertificationRequest version');
  let extensions: CertificateRequest['extensions'];
  const typed: RequestAttribute[] = [];
  if (attributes && attributes.tag === contextTag(0, true)) {
    for (const attribute of children(attributes)) {
      const [type, values] = children(attribute);
      const known = Object.keys(REQUEST_ATTRIBUTE_OIDS).find((name) => REQUEST_ATTRIBUTE_OIDS[name] === oidValue(type));
      if (known !== undefined) typed.push({ type: known, value: stringValue(children(values)[0]) });
      if (oidValue(type) === OID.extensionRequest) {
        const decoded = decodeExtensionSequence(children(values)[0]);
        if (Object.keys(decoded).length > 0) extensions = decoded;
      }
    }
  }
  const signatureAlgorithm = algorithmFrom(algorithm);
  const decoded: CertificateRequest = {
    subject: decodeName(subject),
    publicKey: decodeSubjectPublicKeyInfo(spki),
    signatureAlgorithm,
    signature: signatureFromDer(signatureAlgorithm, bitStringBytes(signatureNode).bytes),
    ...(extensions ? { extensions } : {}),
    ...(typed.length > 0 ? { attributes: typed } : {}),
  };
  RECEIVED_INFO.set(decoded, info.raw);
  return decoded;
}

export function requestSubjectNode(csr: RequestFields): DerNode {
  return children(parseDer(certificationRequestInfoOf(csr)))[1];
}

export function requestExtensionNodes(csr: RequestFields): ExtensionNode[] {
  const attributes = children(parseDer(certificationRequestInfoOf(csr)))[3];
  if (attributes === undefined) return [];
  for (const attribute of children(attributes)) {
    const [type, values] = children(attribute);
    if (oidValue(type) === OID.extensionRequest) return extensionNodes(children(values)[0]);
  }
  return [];
}

export function verifyCertificateRequestSignature(csr: CertificateRequest): boolean {
  return PkiKeyPair.verify(csr.publicKey, certificationRequestInfoOf(csr), csr.signature, csr.signatureAlgorithm);
}

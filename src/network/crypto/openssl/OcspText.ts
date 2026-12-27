import { hexToBytes } from '@/crypto/encoding';
import { der, parseDer } from '@/network/pki/der/Asn1';
import { encodeName } from '@/network/pki/der/DistinguishedName';
import { commaSeparatedName, ONE_LINE_NAME, printedName } from '@/network/pki/der/NamePrinting';
import { OID } from '@/network/pki/der/X509Der';
import { ocspReasonName, OCSP_RESPONSE_STATUS_CODE, type OcspCertId, type OcspRequestMessage, type OcspResponseMessage } from '@/network/pki/OcspWire';
import { certToPem } from '@/network/pki/pem';
import { DIGESTS } from '@/network/pki/signatureAlgorithms';
import type { AdditionalExtension, X509Certificate } from '@/network/pki/X509Certificate';
import { objectLongName } from '@/network/pki/der/objectIdentifiers';
import { extensionTextLines } from './ExtensionText';
import { certificateText } from './OpenSslCertificateText';
import { continuedHex, opensslDate, shownSerial, signatureTextLines } from './OpenSslText';

const STATUS_NAMES: Readonly<Record<OcspResponseMessage['status'], string>> = {
  successful: 'successful', malformedRequest: 'malformedrequest', internalError: 'internalerror',
  tryLater: 'trylater', sigRequired: 'sigrequired', unauthorized: 'unauthorized',
};

export const responseStatusText = ({ status }: OcspResponseMessage): string => `${STATUS_NAMES[status]} (${OCSP_RESPONSE_STATUS_CODE[status]})`;

function certIdText(id: OcspCertId, indent: string): string[] {
  return [
    `${indent}Certificate ID:`, `${indent}  Hash Algorithm: ${objectLongName(DIGESTS[id.hashAlgorithm].oid)}`,
    `${indent}  Issuer Name Hash: ${continuedHex(hexToBytes(id.issuerNameHash))}`, `${indent}  Issuer Key Hash: ${continuedHex(hexToBytes(id.issuerKeyHash))}`,
    `${indent}  Serial Number: ${shownSerial(id.serialNumber)}`,
  ];
}

const nonceNodes = (nonce: string | undefined): { oid: string; critical: boolean; value: Uint8Array }[] =>
  (nonce === undefined ? [] : [{ oid: OID.ocspNonce, critical: false, value: der.octetString(hexToBytes(nonce)) }]);

function titledExtensions(title: string, nodes: readonly { oid: string; critical: boolean; value: Uint8Array }[], indent: string): string[] {
  return nodes.length === 0 ? [] : [`${indent}${title}:`, ...extensionTextLines(nodes, `${indent}    `)];
}

const certificateLines = (certificate: X509Certificate): string[] => [...certificateText(certificate, commaSeparatedName), certToPem(certificate).trimEnd()];

export function ocspRequestText(request: OcspRequestMessage): string[] {
  const { signature, requestor } = request;
  return [
    'OCSP Request Data:', '    Version: 1 (0x0)',
    ...(requestor === undefined ? [] : [`    Requestor Name: DirName:${printedName(parseDer(encodeName(requestor)), ONE_LINE_NAME)}`]),
    '    Requestor List:', ...request.ids.flatMap((id) => certIdText(id, '        ')), ...titledExtensions('Request Extensions', nonceNodes(request.nonce), '    '),
    ...(signature === undefined ? [] : [...signatureTextLines(signature.algorithm, signature.value), ...signature.certificates.flatMap(certificateLines)]),
  ];
}

const nodesOf = (extensions: readonly AdditionalExtension[]): { oid: string; critical: boolean; value: Uint8Array }[] =>
  extensions.map(({ oid, critical, value }) => ({ oid, critical, value: hexToBytes(value) }));

function responderText({ responder }: OcspResponseMessage): string {
  if (responder === undefined) return '';
  return 'name' in responder ? printedName(parseDer(encodeName(responder.name)), ONE_LINE_NAME) : continuedHex(hexToBytes(responder.keyHash));
}

export function ocspResponseText(response: OcspResponseMessage): string[] {
  const code = OCSP_RESPONSE_STATUS_CODE[response.status];
  const lines = ['OCSP Response Data:', `    OCSP Response Status: ${STATUS_NAMES[response.status]} (0x${code.toString(16)})`];
  if (response.status !== 'successful') return lines;
  lines.push('    Response Type: Basic OCSP Response', '    Version: 1 (0x0)', `    Responder Id: ${responderText(response)}`,
    `    Produced At: ${opensslDate(response.producedAt ?? 0)}`, '    Responses:');
  for (const single of response.singles) {
    lines.push(...certIdText(single.certId, '    '), `    Cert Status: ${single.status}`);
    if (single.status === 'revoked') {
      lines.push(`    Revocation Time: ${opensslDate(single.revokedAt ?? 0)}`);
      const reason = single.revocationReason;
      if (reason !== undefined) lines.push(`    Revocation Reason: ${ocspReasonName(reason)} (0x${reason.toString(16)})`);
    }
    lines.push(`    This Update: ${opensslDate(single.thisUpdate)}`);
    if (single.nextUpdate !== undefined) lines.push(`    Next Update: ${opensslDate(single.nextUpdate)}`);
    lines.push(...titledExtensions('Response Single Extensions', nodesOf(single.extensions ?? []), '        '), '');
  }
  lines.push(...titledExtensions('Response Extensions', nonceNodes(response.nonce), '    '));
  if (response.signatureAlgorithm !== undefined && response.signature !== undefined) lines.push(...signatureTextLines(response.signatureAlgorithm, response.signature));
  return [...lines, ...(response.responderCertificates ?? []).flatMap(certificateLines)];
}

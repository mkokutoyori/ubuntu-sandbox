import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { decodeOcspResponse, encodeOcspRequest } from '@/network/pki/der/OcspDer';
import { ocspCertIdFor, OCSP_REQUEST_CONTENT_TYPE, type OcspResponseMessage } from '@/network/pki/OcspWire';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { ocspResponseText } from './OcspText';
import type { OpenSslHost } from './OpenSslHost';
import type { CommandLine } from './OpenSslOptions';
import type { TrustStore } from './OpenSslTrust';

interface Responder { readonly secure: boolean; readonly host: string; readonly port: number; readonly path: string }

const HTTP_PORT = 80;
const HTTPS_PORT = 443;

function responderFrom(url: string): Responder | null {
  const [, scheme, host, port, path = '/'] = /^(https?):\/\/([^/:]+)(?::(\d+))?(\/.*)?$/.exec(url) ?? [];
  if (host === undefined) return null;
  const secure = scheme === 'https';
  return { secure, host, port: port === undefined ? (secure ? HTTPS_PORT : HTTP_PORT) : Number(port), path };
}

function decodedResponse(text: string): OcspResponseMessage | null {
  try { return decodeOcspResponse(fileTextToBytes(text)); } catch { return null; }
}

function responseFromFile(host: OpenSslHost, path: string, say: (text: string) => void): OcspResponseMessage | null {
  if (host.readErrno(path) !== null) {
    say('cert_status: Cannot open OCSP response file');
    return null;
  }
  const response = decodedResponse(host.readFile(path) ?? '');
  if (response === null) say('cert_status: Error reading OCSP response');
  return response;
}

function responseFromResponder(
  host: OpenSslHost, line: CommandLine, certificate: X509Certificate, { certificates }: TrustStore, say: (text: string) => void,
): OcspResponseMessage | null {
  const announced = certificate.extensions?.authorityInfoAccess?.find(({ method }) => method === 'OCSP')?.uri;
  const url = announced ?? line.value('status_url');
  if (url === undefined) {
    say('cert_status: no AIA and no default responder URL');
    return null;
  }
  const responder = responderFrom(url);
  if (responder === null) {
    say("cert_status: can't parse AIA URL");
    return null;
  }
  if (announced !== undefined && line.has('status_verbose')) say(`cert_status: AIA URL: ${announced}`);
  const issuer = certificates.find(({ subject }) => subject === certificate.issuer);
  if (issuer === undefined) {
    say("cert_status: Can't retrieve issuer certificate.");
    return null;
  }
  const address = host.resolveHost(responder.host);
  const request = bytesToFileText(encodeOcspRequest({ ids: [ocspCertIdFor(certificate, issuer)] }));
  const reply = address === null ? undefined : host.httpPost?.(address, responder.port, responder.path, request, {
    Host: `${responder.host}:${responder.port}`, 'Content-Type': OCSP_REQUEST_CONTENT_TYPE,
  }, responder.secure);
  const response = reply?.ok === true ? decodedResponse(reply.body) : null;
  if (response === null) say('cert_status: error querying responder');
  return response;
}

export function stapledResponse(
  host: OpenSslHost, line: CommandLine, certificate: X509Certificate, store: TrustStore, say: (...lines: readonly string[]) => void,
): OcspResponseMessage | null {
  if (line.has('status_verbose')) say('cert_status: callback called');
  const file = line.value('status_file');
  const response = file === undefined ? responseFromResponder(host, line, certificate, store, say) : responseFromFile(host, file, say);
  if (response !== null && line.has('status_verbose')) say('cert_status: ocsp response sent:', ...ocspResponseText(response));
  return response;
}

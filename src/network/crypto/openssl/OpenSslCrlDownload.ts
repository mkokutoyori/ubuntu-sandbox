import { fileTextToBytes } from '@/crypto/encoding';
import { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { children, contextTag, parseDer } from '@/network/pki/der/Asn1';
import { decodeCrl } from '@/network/pki/der/CrlDer';
import { EXTENSION_OID, factsOf, type PointName } from '@/network/pki/validation/CertificateFacts';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';

const HTTP_PORT = 80;
const OK = 200;
const HTTP_CLIENT = '../crypto/http/http_client.c';

interface Location { readonly host: string; readonly port: number; readonly path: string }

const httpError = (code: number, routine: string, reason: string, line: number, data: string): QueuedError =>
  ({ code, library: 'HTTP routines', routine, reason, file: HTTP_CLIENT, line, data });

function httpLocation(names: readonly string[]): Location | null {
  const uri = names.find((name) => /^http:\/\//i.test(name));
  const match = uri === undefined ? null : /^http:\/\/([^/:]+)(?::(\d+))?(\/.*)?$/i.exec(uri);
  return match === null ? null : { host: match[1], port: Number(match[2] ?? HTTP_PORT), path: match[3] ?? '/' };
}

const uris = (name: PointName | null): string[] =>
  (name?.full ?? []).filter(({ tag }) => tag === contextTag(6, false)).map(({ content }) => String.fromCharCode(...content));

function deltaUris(certificate: X509Certificate): string[][] {
  const found = factsOf(certificate).extensions.find(({ oid }) => oid === EXTENSION_OID.freshestCrl);
  if (found === undefined) return [];
  return children(parseDer(found.value)).map((point) => {
    const [name] = children(point);
    const full = name?.tag === contextTag(0, true) ? children(name)[0] : undefined;
    return full?.tag === contextTag(0, true) ? uris({ full: children(full) }) : [];
  });
}

export const revocationHosts = (certificate: X509Certificate): string[] =>
  [...factsOf(certificate).distributionPoints.map(({ name }) => uris(name)), ...deltaUris(certificate)]
    .map(httpLocation).filter((location) => location !== null).map(({ host }) => host);

function decodedList(body: string): CertificateRevocationList | null {
  try {
    const { fields, signature, tbs } = decodeCrl(fileTextToBytes(body));
    return CertificateRevocationList.fromParsed(fields, signature, tbs);
  } catch { return null; }
}

function download(host: OpenSslHost, location: Location, messages: string[]): CertificateRevocationList | null {
  const { port, path } = location;
  const server = `server=http://${location.host}:${port}`;
  const receiving = httpError(0x1e800067, 'OSSL_HTTP_REQ_CTX_exchange', 'error receiving', 912, server);
  const failed = (...errors: readonly QueuedError[]): null => {
    messages.push(withErrors(host, 'Unable to load CRL via CDP', errors));
    return null;
  };
  const address = host.resolveHost(location.host);
  const reply = address === null ? undefined : host.httpGet?.(address, port, path, { Host: `${location.host}:${port}` });
  if (reply === undefined || reply.ok === false) {
    return failed({ code: 0x10000067, library: 'BIO routines', routine: 'BIO_do_connect_retry', reason: 'connect error', file: '../crypto/bio/bio_lib.c', line: 951 });
  }
  if (reply.status !== OK) return failed(httpError(0x1e800069, 'parse_http_line1', 'received error', 474, `code=${reply.status}, reason=${reply.reason}`), receiving);
  return decodedList(reply.body) ?? failed(httpError(0x1e80006e, 'OSSL_HTTP_REQ_CTX_nbio', 'missing asn1 encoding', 793, ''), receiving);
}

export function listsFromDistributionPoints(
  host: OpenSslHost, certificate: X509Certificate,
): { readonly lists: readonly CertificateRevocationList[]; readonly messages: readonly string[] } {
  const messages: string[] = [];
  const fetched = (points: readonly (readonly string[])[]): CertificateRevocationList | null => {
    const location = points.map(httpLocation).find((candidate) => candidate !== null);
    return location === undefined || location === null ? null : download(host, location, messages);
  };
  const base = fetched(factsOf(certificate).distributionPoints.map(({ name }) => uris(name)));
  const delta = base === null ? null : fetched(deltaUris(certificate));
  return { lists: [base, delta].filter((list) => list !== null), messages };
}

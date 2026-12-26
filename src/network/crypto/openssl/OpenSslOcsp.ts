import { bytesToFileText, bytesToHex, fileTextToBytes, } from '@/crypto/encoding';
import { decodeOcspRequest, decodeOcspResponse, encodeOcspRequest, encodeOcspResponse, requestDataOf, responseDataOf } from '@/network/pki/der/OcspDer';
import { canonicalSerial, signatureFromDer, signatureToDer } from '@/network/pki/der/X509Der';
import {
  certIdIsIssuedBy, ocspCertIdFor, ocspCertIdForSerial, OCSP_REQUEST_CONTENT_TYPE, ocspReasonName, responderIdOf, sameCertId, signOcspResponse,
  type OcspCertId, type OcspHashAlgorithm, type OcspRequestMessage, type OcspResponseMessage, type OcspSingle,
} from '@/network/pki/OcspWire';
import { PkiKeyPair, publicKeyOf, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { algorithmFor, type X509Certificate } from '@/network/pki/X509Certificate';
import { basicResponseRefusal, type OcspProblem, type OcspRefusal, type OcspVerificationFlags } from '@/network/pki/validation/OcspVerification';
import { verifyErrorText } from '@/network/pki/validation/verificationErrors';
import { asn1LibraryError } from './Asn1Dump';
import { notDecodable } from './OpenSslPkcs7';
import { CertificateIndex } from './CertificateIndex';
import { OCSP_OPTIONS } from './OcspOptionTable';
import { ocspRequestText, ocspResponseText, responseStatusText } from './OcspText';
import { unpackedRevocation } from './OpenSslCa';
import { chosenSignatureAlgorithm, itemVerificationErrors } from './OpenSslCertificateSigning';
import { findDigest } from './OpenSslDigests';
import { fetchUnsupported, keyMismatchErrors, printErrors, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { outputRefusal, readInputText, refused, type Loaded } from './OpenSslIo';
import { loadCertificate, loadCertificates, loadPrivateKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { opensslDate } from './OpenSslText';
import { Transcript } from './OpenSslTranscript';
import { trustStoreFrom } from './OpenSslTrust';
import { pathParametersFrom } from './OpenSslVerificationOptions';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DEFAULT_VALIDITY_PERIOD = 300;
const NONCE_LENGTH = 16;
const USAGE = 'ocsp: Use -help for summary.';
const VERIFY_FILE = '../crypto/ocsp/ocsp_vfy.c';

const ocspError = (reason: number, routine: string, text: string, file: string, line: number, data?: string): QueuedError =>
  ({ code: 0x13800000 + reason, library: 'OCSP routines', routine, reason: text, file, line, ...(data === undefined ? {} : { data }) });

const NOT_A_NUMBER: QueuedError = {
  code: 0x11000064, library: 'X509 V3 routines', routine: 's2i_ASN1_INTEGER', reason: 'bn dec2bn error', file: '../crypto/x509/v3_utl.c', line: 216,
};

const urlError = (code: number, routine: string, reason: string, line: number, data?: string): QueuedError =>
  ({ code: 0x1e800000 + code, library: 'HTTP routines', routine, reason, file: '../crypto/http/http_lib.c', line, ...(data === undefined ? {} : { data }) });

const SIMPLE_REFUSALS: Readonly<Record<OcspProblem, QueuedError>> = {
  'signer-not-found': ocspError(118, 'OCSP_basic_verify', 'signer certificate not found', VERIFY_FILE, 102),
  'no-revocation-data': ocspError(111, 'ocsp_check_ids', 'response contains no revocation data', VERIFY_FILE, 268),
  'missing-signing-usage': ocspError(103, 'ocsp_check_delegated', 'missing ocspsigning usage', VERIFY_FILE, 368),
  'root-not-trusted': ocspError(112, 'OCSP_basic_verify', 'root ca not trusted', VERIFY_FILE, 146),
};

class Stopped extends Error {
  constructor(readonly status: number) { super(); }
}

interface Responder {
  readonly certificate: X509Certificate;
  readonly key: PkiPrivateKey;
  readonly authorities: readonly X509Certificate[];
  readonly others: readonly X509Certificate[];
  readonly algorithm: Loaded<string>;
  readonly certIdDigest: OcspHashAlgorithm | null;
}

interface Asked {
  readonly ids: OcspCertId[];
  readonly names: string[];
  readonly issuers: X509Certificate[];
}

interface Endpoint {
  readonly host: string;
  readonly port: string;
  readonly path: string;
  readonly secure: boolean;
}

type ParsedLocation = Endpoint | QueuedError;

function parsedLocation(url: string): ParsedLocation {
  const separator = url.indexOf('://');
  const scheme = separator < 0 ? '' : url.slice(0, separator);
  const rest = (separator < 0 ? url : url.slice(separator + 3)).replace(/^[^@]*@/, '');
  const [, host, colon, digits, tail] = /^(\[[^\]]*\]|[^:/?#]*)(:?)(\d*)(.*)$/s.exec(rest)!;
  if (colon === ':' && (digits === '' || Number(digits) > 65535)) return urlError(0x7b, 'OSSL_parse_url', 'invalid port number', 175, `${digits}${tail}`);
  if (tail !== '' && !/^[/?#]/.test(tail)) return urlError(0x7d, 'OSSL_parse_url', 'invalid url path', 186);
  if (!['', 'http', 'https'].includes(scheme)) return urlError(0x7c, 'OSSL_HTTP_parse_url', 'invalid url scheme', 271);
  const secure = scheme === 'https';
  return { host, port: colon === ':' && Number(digits) !== 0 ? digits : secure ? '443' : '80', path: tail.startsWith('/') ? tail : `/${tail}`, secure };
}

class OcspCommand {
  private readonly transcript = new Transcript();

  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) {}

  run(): OpenSslResult {
    const target = { path: this.line.value('out'), mode: 'text' as const };
    let status = 0;
    try {
      this.perform();
    } catch (stop) {
      if (!(stop instanceof Stopped)) throw stop;
      status = stop.status;
    }
    return this.transcript.result(this.host, target, status);
  }

  private stop(status: number, ...messages: readonly string[]): never {
    for (const message of messages) this.transcript.say(message);
    throw new Stopped(status);
  }

  private stopWithErrors(errors: readonly QueuedError[], ...messages: readonly string[]): never {
    return this.stop(1, ...messages, ...(errors.length === 0 ? [] : [printErrors(this.host, errors)]));
  }

  private obtained<T>(read: Loaded<T>, ...trailer: readonly string[]): T {
    return read.ok === false ? this.stop(1, read.error, ...trailer) : read.value;
  }

  private perform(): void {
    const { host, line } = this;
    const asked = this.askedCertificates();
    if (line.rest.length > 0) this.stop(1, USAGE);
    const location = this.location();
    const [respin, reqin, index] = [line.value('respin'), line.value('reqin'), line.value('index')];
    const port = line.value('port') ?? location?.port;
    if (asked.ids.length === 0 && reqin === undefined && respin === undefined && !(port !== undefined && index !== undefined)) this.stop(1, USAGE);
    const unwritable = outputRefusal(host, { path: line.value('out'), mode: 'text' });
    if (unwritable !== null) this.stop(1, unwritable);
    let request: OcspRequestMessage | null = asked.ids.length > 0 ? { ids: asked.ids } : reqin === undefined ? null : this.readMessage(reqin, 'request', decodeOcspRequest);
    const nonce = line.lastOf(['nonce', 'no_nonce']);
    const addsNonce = nonce === 'nonce' || (nonce === undefined && asked.ids.length > 0);
    const responder = this.responder();
    const table = index === undefined ? null : this.obtained(responder === null
      ? refused('Responder mode requires certificate, key, and CA.') : CertificateIndex.read(host, index, true));
    if (request === null && port !== undefined && respin === undefined) return this.serve(port, responder!, table!);
    if (request === null && (line.has('signer') || line.has('reqout') || this.endpoint(location) !== null || addsNonce || index !== undefined)) {
      this.stop(1, 'Need an OCSP request for this operation!');
    }
    if (request !== null && addsNonce) request = { ids: request.ids, nonce: bytesToHex(host.randomBytes(NONCE_LENGTH)) };
    if (request !== null) request = this.signedRequest(request);
    if (request !== null && (line.has('text') || line.has('req_text'))) this.print(ocspRequestText(request));
    if (line.has('reqout')) this.write(line.value('reqout')!, encodeOcspRequest(request!));
    const response = table !== null ? this.answer(request!, responder!, table) : this.fetched(request, this.endpoint(location), respin);
    if (response === null) return undefined;
    return this.examine(response, request, asked, table !== null);
  }

  private location(): Endpoint | null {
    const url = this.line.value('url');
    const parsed = url === undefined ? null : parsedLocation(url);
    return parsed === null || 'code' in parsed ? null : parsed;
  }

  private print(lines: readonly string[]): void {
    this.transcript.print(lines.map((text) => `${text}\n`).join(''));
  }

  private write(path: string, bytes: Uint8Array): void {
    const refusal = outputRefusal(this.host, { path, mode: 'binary' });
    if (refusal !== null) this.stop(1, refusal);
    this.host.writeFile(path, bytesToFileText(bytes));
  }

  private readMessage<T>(path: string, kind: string, decode: (bytes: Uint8Array) => T): T {
    const text = this.obtained(readInputText(this.host, path, 'binary'));
    const bytes = fileTextToBytes(text);
    try { return decode(bytes); } catch {
      const errors = bytes.length === 0 ? [] : notDecodable(`OCSP_${kind.toUpperCase()}`);
      return this.stopWithErrors(errors, `Error reading OCSP ${kind}`);
    }
  }

  private digestNamed(name: string, ...trailer: readonly string[]): OcspHashAlgorithm {
    const digest = findDigest(name);
    return digest === null || digest.rsaName === null || digest.rsaName === 'md5sha1' ? this.unknownDigest(name, ...trailer) : digest.rsaName;
  }

  private unknownDigest(name: string, ...trailer: readonly string[]): never {
    return this.stopWithErrors([fetchUnsupported(`${name} : 0`, '<null>')], `ocsp: Unknown option or message digest: ${name}`, ...trailer);
  }

  private askedCertificates(): Asked {
    const asked: Asked = { ids: [], names: [], issuers: [] };
    let digest: OcspHashAlgorithm = 'sha1';
    let pending = false;
    const issuer = (): X509Certificate => asked.issuers[asked.issuers.length - 1] ?? this.stop(1, 'No issuer certificate specified');
    for (const [name, value] of this.line.inOrder()) {
      switch (name) {
        case 'url': {
          const parsed = parsedLocation(value);
          if ('code' in parsed) this.stopWithErrors([parsed], 'ocsp Error parsing -url argument');
          break;
        }
        case 'header': if (!value.includes('=')) this.stop(1, 'Missing = in header key=value', USAGE); break;
        case 'rcid': this.digestNamed(value, USAGE); break;
        case 'issuer': asked.issuers.push(this.obtained(loadCertificate(this.host, value, 'issuer certificate'))); break;
        case 'cert':
          asked.ids.push(ocspCertIdFor(this.obtained(loadCertificate(this.host, value, 'certificate')), issuer(), digest));
          asked.names.push(value);
          pending = false;
          break;
        case 'serial':
          asked.ids.push(ocspCertIdForSerial(this.serialNumber(value), issuer(), digest));
          asked.names.push(value);
          pending = false;
          break;
        case '':
          if (pending) this.stop(1, 'ocsp: Digest must be before -cert or -serial', USAGE);
          digest = this.digestNamed(value, USAGE);
          pending = true;
          break;
        default: break;
      }
    }
    if (this.line.rest.length === 0 && pending) this.stop(1, 'ocsp: Digest must be before -cert or -serial', USAGE);
    return asked;
  }

  private serialNumber(text: string): string {
    const match = /^(?:0[xX]([0-9a-fA-F]+)|(\d+))$/.exec(text);
    if (match === null) return this.stopWithErrors([NOT_A_NUMBER], `Error converting serial number ${text}`);
    return canonicalSerial(match[1] ?? BigInt(match[2]).toString(16));
  }

  private responder(): Responder | null {
    const { host, line } = this;
    const wanted = line.value('rmd');
    const digest = wanted === undefined ? null : findDigest(wanted)?.label ?? this.unknownDigest(wanted);
    const signer = line.value('rsigner');
    if (signer === undefined) return null;
    const certificate = this.obtained(loadCertificate(host, signer, 'responder certificate'), 'Error loading responder certificate');
    const authorities = this.obtained(loadCertificates(host, line.value('CA'), 'CA certificates'));
    const others = line.value('rother') === undefined ? [] : this.obtained(loadCertificates(host, line.value('rother'), 'responder other certificates'));
    const pass = passPhraseSource(host, line.value('passin'));
    if (pass.ok === false) return this.stop(1, passPhraseFailure(host, line.value('passin')!, 'Error getting password', pass.error));
    const key = this.obtained(loadPrivateKey(host, line.value('rkey') ?? signer, pass.value, 'responder private key'));
    return {
      certificate, key, authorities, others, algorithm: chosenSignatureAlgorithm(host, { key, digest, options: line.values('rsigopt') }),
      certIdDigest: line.value('rcid') === undefined ? null : this.digestNamed(line.value('rcid')!),
    };
  }

  private endpoint(location: Endpoint | null): Endpoint | null {
    const { line } = this;
    const order = line.lastOf(['url', 'host']);
    if (order === undefined) return null;
    const [name, embeddedPort] = (line.value('host') ?? '').split(':');
    const base = location ?? { host: name, port: embeddedPort ?? '80', path: '/', secure: false };
    return {
      ...base, ...(order === 'host' ? { host: name } : {}), port: line.value('port') ?? (order === 'host' && embeddedPort !== undefined ? embeddedPort : base.port),
      path: line.value('path') === undefined ? base.path : `/${line.value('path')!.replace(/^\//, '')}`,
    };
  }

  private signedRequest(request: OcspRequestMessage): OcspRequestMessage {
    const { host, line } = this;
    const signer = line.value('signer');
    if (signer === undefined) return request;
    const certificate = this.obtained(loadCertificate(host, signer, 'signer certificate'), 'Error loading signer certificate');
    const others = line.value('sign_other') === undefined ? [] : this.obtained(loadCertificates(host, line.value('sign_other'), 'signer certificates'));
    const key = this.obtained(loadPrivateKey(host, line.value('signkey') ?? signer, null, 'signer private key'));
    if (publicKeyOf(key).material !== certificate.publicKey.material) {
      this.stopWithErrors([
        ...keyMismatchErrors(certificate.publicKey, key),
        ocspError(110, 'OCSP_request_sign', 'private key does not match certificate', '../crypto/ocsp/ocsp_cl.c', 95),
      ], 'Error signing OCSP request');
    }
    const named: OcspRequestMessage = { ids: request.ids, ...(request.nonce === undefined ? {} : { nonce: request.nonce }), requestor: certificate.subject };
    const algorithm = algorithmFor(undefined, key);
    return {
      ...named,
      signature: { algorithm, value: PkiKeyPair.sign(key, requestDataOf(named), algorithm), certificates: line.has('no_certs') ? [] : [certificate, ...others] },
    };
  }

  private answer(request: OcspRequestMessage, responder: Responder, table: CertificateIndex): OcspResponseMessage {
    const { host, line } = this;
    if (request.ids.length === 0) return { status: 'malformedRequest', singles: [] };
    const now = Math.floor(host.now() / 1000) * 1000;
    const [minutes, days] = [line.value('nmin'), line.value('ndays')];
    const nextUpdate = minutes === undefined && days === undefined ? undefined : now + Number(days ?? 0) * DAY + Number(minutes ?? 0) * MINUTE;
    const singles = request.ids.map((id): OcspSingle => {
      const authority = responder.authorities.find((candidate) => certIdIsIssuedBy(id, candidate));
      const certId = authority === undefined || responder.certIdDigest === null ? id : ocspCertIdForSerial(id.serialNumber, authority, responder.certIdDigest);
      const base = { certId, thisUpdate: now, ...(nextUpdate === undefined ? {} : { nextUpdate }) };
      const entry = authority === undefined ? undefined : table.bySerial(id.serialNumber);
      if (entry?.type === 'V') return { ...base, status: 'good' };
      const revocation = entry?.type === 'R' ? unpackedRevocation(entry.revocation) : null;
      if (revocation === null || 'problem' in revocation) return { ...base, status: 'unknown' };
      return {
        ...base, status: 'revoked', revokedAt: revocation.date, ...(revocation.reason === null ? {} : { revocationReason: revocation.reason }),
        ...(revocation.additional.length === 0 ? {} : { extensions: revocation.additional }),
      };
    });
    if (responder.algorithm.ok === false) {
      this.transcript.say(responder.algorithm.error);
      return { status: 'internalError', singles: [] };
    }
    if (publicKeyOf(responder.key).material !== responder.certificate.publicKey.material) {
      this.stopWithErrors([
        ...keyMismatchErrors(responder.certificate.publicKey, responder.key),
        ocspError(110, 'OCSP_basic_sign_ctx', 'private key does not match certificate', '../crypto/ocsp/ocsp_srv.c', 181), ...UNSIGNED_RESPONSE,
      ]);
    }
    const signed = signOcspResponse({
      status: 'successful', responder: responderIdOf(responder.certificate, line.has('resp_key_id')), producedAt: now, singles,
      ...(request.nonce === undefined ? {} : { nonce: request.nonce }),
      responderCertificates: line.has('resp_no_certs') ? [] : [responder.certificate, ...responder.others],
    }, responder.key, responder.algorithm.value);
    return line.has('badsig') ? corrupted(signed) : signed;
  }

  private fetched(request: OcspRequestMessage | null, endpoint: Endpoint | null, respin: string | undefined): OcspResponseMessage | null {
    if (endpoint === null) return respin === undefined ? null : this.readMessage(respin, 'response', decodeOcspResponse);
    const { host, line } = this;
    const headers = Object.fromEntries(line.values('header').map((entry) => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]));
    const failed = (reason: string): never => this.stop(1, 'Error querying OCSP responder', reason);
    const address = host.resolveHost(endpoint.host);
    if (address === null || host.httpPost === undefined) return failed(withErrors(host, '', [CONNECT_ERROR]));
    const reply = host.httpPost(address, Number(endpoint.port), endpoint.path, bytesToFileText(encodeOcspRequest(request!)), {
      Host: `${endpoint.host}:${endpoint.port}`, ...headers, 'Content-Type': OCSP_REQUEST_CONTENT_TYPE,
    }, endpoint.secure);
    if (reply.ok === false) return failed(withErrors(host, '', [CONNECT_ERROR]));
    try { return decodeOcspResponse(fileTextToBytes(reply.body)); } catch { return failed(''); }
  }

  private examine(response: OcspResponseMessage, request: OcspRequestMessage | null, asked: Asked, answeredHere: boolean): void {
    const { line } = this;
    if (line.has('respout')) this.write(line.value('respout')!, encodeOcspResponse(response));
    if (response.status !== 'successful') {
      this.print([`Responder Error: ${responseStatusText(response)}`]);
      if (!line.has('ignore_err')) this.stop(1);
    }
    if (line.has('text') || line.has('resp_text')) this.print(ocspResponseText(response));
    if (answeredHere) return;
    const store = this.obtained(trustStoreFrom(this.host, line));
    const otherFile = line.lastOf(['VAfile', 'verify_other']);
    const others = otherFile === undefined ? [] : this.obtained(loadCertificates(this.host, line.value(otherFile), 'validator certificates'));
    if (response.status !== 'successful') this.stopWithErrors([ocspError(108, 'OCSP_response_get1_basic', 'no response data', '../crypto/ocsp/ocsp_cl.c', 169)], 'Error parsing response');
    const parameters = this.obtained(pathParametersFrom(line, this.host.now()));
    let verified = true;
    if (!line.has('noverify')) {
      if (request?.nonce !== undefined && response.nonce === undefined) this.transcript.say('WARNING: no nonce in response');
      else if (request?.nonce !== undefined && response.nonce !== request.nonce) this.stop(1, 'Nonce Verify error');
      const input = { response, store: { store: store.certificates, storedLists: () => store.lists }, parameters };
      let refusal = basicResponseRefusal({ ...input, others, flags: this.verificationFlags() });
      const retried = refusal !== null && asked.issuers.length > 0 ? basicResponseRefusal({ ...input, others: asked.issuers, flags: { trustOther: true } }) : undefined;
      const errors = [...(refusal === null ? [] : this.refusalErrors(refusal, response)), ...(retried === undefined || retried === null ? [] : this.refusalErrors(retried, response))];
      if (retried === null) refusal = null;
      verified = refusal === null;
      if (verified) this.transcript.say('Response verify OK');
      else {
        this.transcript.say('Response Verify Failure');
        if (errors.length > 0) this.transcript.say(printErrors(this.host, errors));
      }
    }
    if (!this.summarize(response, request, asked) || !verified) this.stop(1);
  }

  private verificationFlags(): OcspVerificationFlags {
    const { line } = this;
    return {
      trustOther: line.has('VAfile') || line.has('trust_other'), skipSignature: line.has('no_signature_verify'), skipCertificate: line.has('no_cert_verify'),
      skipChainMaterial: line.has('no_chain'), skipCertificateChecks: line.has('no_cert_checks'), skipExplicit: line.has('no_explicit'), ignoreEmbedded: line.has('no_intern'),
    };
  }

  private refusalErrors(refusal: OcspRefusal, response: OcspResponseMessage): readonly QueuedError[] {
    if (refusal.kind === 'certificate') {
      return [ocspError(101, 'ocsp_verify_signer', 'certificate verify error', VERIFY_FILE, 57, `Verify error: ${verifyErrorText(refusal.error)}`)];
    }
    if (refusal.kind === 'policy') return refusal.problems.map((problem) => SIMPLE_REFUSALS[problem]);
    return [
      ...itemVerificationErrors({ key: refusal.signer.publicKey, content: responseDataOf(response), algorithm: response.signatureAlgorithm!, signature: response.signature! }),
      ocspError(117, 'ocsp_verify', 'signature failure', VERIFY_FILE, 88),
    ];
  }

  private validityErrors(single: OcspSingle): QueuedError[] {
    const now = Math.floor(this.host.now() / 1000) * 1000;
    const tolerance = Number(this.line.value('validity_period') ?? DEFAULT_VALIDITY_PERIOD) * 1000;
    const age = this.line.value('status_age');
    const problem = (reason: number, text: string, line: number): QueuedError => ocspError(reason, 'OCSP_check_validity', text, '../crypto/ocsp/ocsp_cl.c', line);
    return [
      ...(single.thisUpdate > now + tolerance ? [problem(126, 'status not yet valid', 317)] : []),
      ...(age !== undefined && single.thisUpdate <= now - Number(age) * 1000 ? [problem(127, 'status too old', 328)] : []),
      ...(single.nextUpdate !== undefined && single.nextUpdate <= now - tolerance ? [problem(125, 'status expired', 344)] : []),
      ...(single.nextUpdate !== undefined && single.nextUpdate < single.thisUpdate ? [problem(124, 'nextupdate before thisupdate', 351)] : []),
    ];
  }

  private summarize(response: OcspResponseMessage, request: OcspRequestMessage | null, { ids, names }: Asked): boolean {
    if (request === null || names.length === 0) return true;
    let complete = true;
    ids.forEach((id, index) => {
      const single = response.singles.find(({ certId }) => sameCertId(certId, id));
      this.transcript.print(`${names[index]}: `);
      if (single === undefined) {
        this.transcript.print('ERROR: No Status found.\n');
        complete = false;
        return;
      }
      const errors = this.validityErrors(single);
      if (errors.length > 0) this.transcript.print(`WARNING: Status times invalid.\n${printErrors(this.host, errors)}\n`);
      this.print([
        single.status, `\tThis Update: ${opensslDate(single.thisUpdate)}`, ...(single.nextUpdate === undefined ? [] : [`\tNext Update: ${opensslDate(single.nextUpdate)}`]),
        ...(single.status !== 'revoked' ? [] : [
          ...(single.revocationReason === undefined ? [] : [`\tReason: ${ocspReasonName(single.revocationReason)}`]), `\tRevocation Time: ${opensslDate(single.revokedAt ?? 0)}`,
        ]),
      ]);
    });
    return complete;
  }

  private serve(port: string, responder: Responder, table: CertificateIndex): void {
    const { host, line } = this;
    if (host.serveHttp === undefined) this.stop(1, 'ocsp: Error setting up accept BIO');
    const encoded = (response: OcspResponseMessage): string => bytesToFileText(encodeOcspResponse(response));
    let remaining = line.value('nrequest') === undefined ? null : Number(line.value('nrequest'));
    let current = table;
    const pid = host.processId?.() ?? 1;
    const listener = host.serveHttp!(Number(port), pid, (body) => {
      const reread = CertificateIndex.read(host, table.path, true);
      if (reread.ok) current = reread.value;
      let request: OcspRequestMessage | null = null;
      try { request = decodeOcspRequest(fileTextToBytes(body)); } catch { request = null; }
      const response: OcspResponseMessage = request === null ? { status: 'malformedRequest', singles: [] } : this.answer(request, responder, current);
      if (remaining !== null && --remaining <= 0 && listener !== false) listener.stop();
      return { status: 200, body: encoded(response) };
    });
    if (listener === false) this.stop(1, 'ocsp: Error starting accept', printErrors(host, ADDRESS_IN_USE));
    this.transcript.print(`ACCEPT 0.0.0.0:${port} PID=${pid}\n`);
    this.transcript.say('ocsp: waiting for OCSP client connections...');
  }
}

const CONNECT_ERROR: QueuedError = {
  code: 0x10000067, library: 'BIO routines', routine: 'BIO_do_connect_retry', reason: 'connect error', file: '../crypto/bio/bio_lib.c', line: 951,
};

const UNSIGNED_RESPONSE: readonly QueuedError[] = [
  asn1LibraryError(222, 'asn1_template_ex_i2d', 'illegal zero content', 'tasn_enc.c', 374), asn1LibraryError(112, 'ASN1_item_pack', 'encode error', 'asn_pack.c', 33),
];

const ADDRESS_IN_USE: readonly QueuedError[] = [
  { code: 0x80000062, library: 'system library', routine: 'BIO_listen', reason: 'Address already in use', file: '../crypto/bio/bio_sock2.c', line: 246, data: 'calling bind()' },
  { code: 0x10000075, library: 'BIO routines', routine: 'BIO_listen', reason: 'unable to bind socket', file: '../crypto/bio/bio_sock2.c', line: 248 },
];

function corrupted(response: OcspResponseMessage): OcspResponseMessage {
  const algorithm = response.signatureAlgorithm!;
  const bytes = Uint8Array.from(signatureToDer(algorithm, response.signature!));
  bytes[bytes.length - 1] ^= 1;
  return { ...response, signature: signatureFromDer(algorithm, bytes) };
}

export function runOcsp(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(OCSP_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  return new OcspCommand(host, parsed.line).run();
}


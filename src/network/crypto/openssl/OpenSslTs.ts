import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { der } from '@/network/pki/der/Asn1';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import { compatibleName } from '@/network/pki/der/NamePrinting';
import { factsOf } from '@/network/pki/validation/CertificateFacts';
import type { PathParameters } from '@/network/pki/validation/PathValidation';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { CommandSession, resultOf } from './CommandSession';
import { createConfiguredObjects } from './ConfiguredObjects';
import { UNKNOWN_OBJECT_NAME } from './ExtensionSyntax';
import { hexadecimalString } from './HexadecimalText';
import { TS_OPTIONS } from './MessageOptionTables';
import { DEFAULT_MESSAGE_DIGEST } from './MessageSignature';
import { readConfiguration, type ConfigFile } from './OpenSslConfig';
import { OPENSSL_DEFAULT_CONFIG } from './OpenSslConfigFile';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { openFailed, printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText, type Loaded } from './OpenSslIo';
import { loadCertificates, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { trustStoreFrom } from './OpenSslTrust';
import { pathParametersFrom, VALIDATION_OPTIONS } from './OpenSslVerificationOptions';
import { digestIdentifier } from './SignedData';
import { TimestampAuthority } from './TimestampAuthority';
import { encodedRequest, encodedResponse, imprintOf, isRefusal, parsedItem, receivedResponse, receivedToken, requestFrom, type ReceivedResponse } from './TimestampStructures';
import { infoText, requestText, responseText } from './TimestampText';
import { statusProblem, timestampProblem, type ExpectedTimestamp, type TimestampTrust } from './TimestampVerification';

const TYPICAL_USES = `
Typical uses:
 openssl ts -query [-rand file...] [-config file] [-data file]
    [-digest hexstring] [-tspolicy oid] [-no_nonce] [-cert]
    [-in file] [-out file] [-text]

 openssl ts -reply [-config file] [-section tsa_section]
    [-queryfile file] [-passin password]
    [-signer tsa_cert.pem] [-inkey private_key.pem]
    [-chain certs_file.pem] [-tspolicy oid]
    [-in file] [-token_in] [-out file] [-token_out]
    [-text] [-engine id]

 openssl ts -verify -CApath dir -CAfile root-cert.pem -CAstore uri
   -untrusted extra-certs.pem [-data file] [-digest hexstring]
    [-queryfile request.tsq] -in response.tsr [-token_in] ...
`;

const MODES = ['query', 'reply', 'verify'] as const;
const NONCE_LENGTH = 8;
const ABSENT_FILE = '<NULL>';

class VerificationFailure extends Error {}

class TimestampCommand extends CommandSession {
  private readonly config: ConfigFile;

  private readonly parameters: PathParameters;

  private readonly digest: OpenSslDigest | null;

  private readonly passPhrase: string | null;

  private readonly mode: typeof MODES[number];

  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) {
    super();
    this.parameters = this.obtained(pathParametersFrom(line, host.now()));
    const modes = line.inOrder().filter(([name]) => (MODES as readonly string[]).includes(name));
    if (modes.length !== 1 || line.rest.length > 0) this.usage();
    this.mode = modes[0][0] as typeof MODES[number];
    this.digest = line.unknown === null ? null : findDigest(line.unknown) ?? this.usage(`ts: Unknown option or message digest: ${line.unknown}`);
    this.passPhrase = this.replyPassPhrase();
    const path = line.value('config') ?? host.environmentVariable?.('OPENSSL_CONF') ?? OPENSSL_DEFAULT_CONFIG;
    this.config = this.obtained(readConfiguration(host, 'ts', path));
    this.say(`Using configuration from ${path}`);
    const objects = createConfiguredObjects(host, this.config, (file, errno) => this.say(printErrors(host, openFailed(file, 'r', errno))));
    if (objects !== null) this.say(objects.message, ...(objects.errors.length === 0 ? [] : [printErrors(host, objects.errors)]));
  }

  run(): OpenSslResult {
    const { line } = this;
    const given = (name: string): boolean => line.has(name);
    if (this.mode === 'verify') {
      if (!given('in') || ['queryfile', 'data', 'digest'].filter(given).length !== 1) this.usage();
      return this.verify();
    }
    if (VALIDATION_OPTIONS.some((entry) => entry.kind === 'option' && given(entry.name))) this.usage();
    if (this.mode === 'query') {
      if (given('data') && given('digest')) this.usage();
      return this.query();
    }
    if (given('in') ? given('queryfile') : given('token_in')) this.usage();
    return this.reply();
  }

  private usage(...messages: readonly string[]): never {
    return this.refuse(...messages, 'ts: Use -help for summary.');
  }

  private replyPassPhrase(): string | null {
    const source = this.line.value('passin');
    if (this.mode !== 'reply' || source === undefined) return null;
    const read = passPhraseSource(this.host, source);
    return read.ok === false ? this.refuse(passPhraseFailure(this.host, source, 'Error getting password.', read.error)) : read.value;
  }

  private failure(...errors: readonly QueuedError[]): never {
    return this.refuse(...(errors.length === 0 ? [] : [printErrors(this.host, errors)]));
  }

  private written(text: () => string, encoded: () => Uint8Array, errors: readonly QueuedError[] = []): OpenSslResult {
    const readable = this.line.has('text');
    const target = { path: this.line.value('out'), mode: readable ? 'text' as const : 'binary' as const };
    const refusal = outputRefusal(this.host, target);
    if (refusal !== null) this.refuse(refusal);
    if (errors.length > 0) this.say(printErrors(this.host, errors));
    return finishWith(this.host, target, readable ? text() : bytesToFileText(encoded()), this.messages.join('\n'));
  }

  private bytesOf(path: string | undefined, errors: (queue: readonly QueuedError[]) => never): Uint8Array {
    const errno = path === undefined ? 'EFAULT' : this.host.readErrno(path);
    return errno === null ? fileTextToBytes(this.host.readFile(path!) ?? '') : errors(openFailed(path ?? ABSENT_FILE, 'rb', errno));
  }

  private query(): OpenSslResult {
    const { line, host } = this;
    if (line.has('in')) {
      const node = parsedItem('TS_REQ', fileTextToBytes(this.obtained(readInputText(host, line.value('in'), 'binary'))));
      return isRefusal(node) ? this.failure(...node) : this.written(() => requestText(requestFrom(node)), () => node.raw);
    }
    const digest = this.digest ?? findDigest(DEFAULT_MESSAGE_DIGEST)!;
    const refuse = (message: string, ...errors: readonly QueuedError[]): never => {
      this.say(message, 'could not create query');
      return this.failure(...errors);
    };
    const imprint = this.imprint(digest, refuse);
    const policy = line.value('tspolicy');
    const object = policy === undefined ? null : objectByText(policy)?.oid ?? refuse(`cannot convert ${policy} to OID`, UNKNOWN_OBJECT_NAME);
    const request = {
      version: 1, imprint: imprintOf(digestIdentifier(digest), imprint), policy: object,
      nonce: line.has('no_nonce') ? null : der.integer(host.randomBytes(NONCE_LENGTH).reduce((value, byte) => value * 256n + BigInt(byte), 0n)),
      wantsCertificate: line.has('cert'), extensions: [],
    };
    return this.written(() => requestText(request), () => encodedRequest(request));
  }

  private imprint(digest: OpenSslDigest, refuse: (message: string, ...errors: readonly QueuedError[]) => never): Uint8Array {
    const text = this.line.value('digest');
    if (text === undefined) return digest.hash.digest(fileTextToBytes(this.obtained(readInputText(this.host, this.line.value('data'), 'binary'))));
    const read = hexadecimalString(text);
    const message = `bad digest, ${digest.hash.digestSize} bytes must be specified`;
    if ('error' in read) return refuse(message, read.error);
    return read.bytes.length === digest.hash.digestSize ? read.bytes : refuse(message);
  }

  private received(errors: (queue: readonly QueuedError[]) => never): ReceivedResponse {
    const bytes = this.bytesOf(this.line.value('in'), errors);
    const received = this.line.has('token_in') ? receivedToken(bytes) : receivedResponse(bytes);
    return isRefusal(received) ? errors(received) : received;
  }

  private reply(): OpenSslResult {
    return this.line.has('in') ? this.writtenResponse(this.received((errors) => this.failure(...errors))) : this.respond();
  }

  private writtenResponse({ response, token }: ReceivedResponse, errors: readonly QueuedError[] = []): OpenSslResult {
    const info = token?.info ?? null;
    if (!this.line.has('token_out')) return this.written(() => responseText(response.status, info), () => encodedResponse(response), errors);
    return this.written(() => (info === null ? '' : infoText(info)), () => response.token ?? new Uint8Array(0), errors);
  }

  private respond(): OpenSslResult {
    const { line, host } = this;
    const refuse = (errors: readonly QueuedError[]): never => {
      this.say('Response is not generated.');
      return this.failure(...errors);
    };
    const query = this.bytesOf(line.value('queryfile'), refuse);
    const authority = new TimestampAuthority(host, this.config, {
      section: line.value('section'), engine: line.value('engine'), signer: line.value('signer'), key: line.value('inkey'), passPhrase: this.passPhrase,
      chain: line.value('chain'), policy: line.value('tspolicy'), digest: this.digest,
    });
    const { response, errors, messages } = authority.answer(query);
    this.say(...messages);
    if (response === null) return refuse(errors);
    this.say('Response has been generated.');
    const own = receivedResponse(encodedResponse(response));
    return this.writtenResponse(isRefusal(own) ? { response, token: null } : own, errors);
  }

  private verify(): OpenSslResult {
    const { host, line } = this;
    let errors: readonly QueuedError[] = [];
    const stop = (queue: readonly QueuedError[]): never => {
      errors = queue;
      throw new VerificationFailure();
    };
    const outcome = (text: string, status: number): OpenSslResult => {
      if (errors.length > 0) this.say(printErrors(host, errors));
      return { output: `Verification: ${text}\n`, stderr: this.messages.join('\n'), exitCode: status, raw: true };
    };
    try {
      const { response, token } = this.received(stop);
      const expected = this.expected(stop);
      const trust = this.trust({ ...this.parameters, purpose: this.parameters.purpose ?? 'timestampsign' });
      const refusal = line.has('token_in') ? null : statusProblem(response.status);
      if (refusal !== null) stop([refusal]);
      const problem = timestampProblem(token!, expected, trust);
      if (problem !== null) stop(problem);
      return outcome('OK', 0);
    } catch (error) {
      if (error instanceof VerificationFailure) return outcome('FAILED', 1);
      throw error;
    }
  }

  private loadedOrFailed<T>(read: Loaded<T>): T {
    if (read.ok !== false) return read.value;
    this.say(read.error);
    throw new VerificationFailure();
  }

  private expected(stop: (queue: readonly QueuedError[]) => never): ExpectedTimestamp {
    const { line } = this;
    const nothing: ExpectedTimestamp = { policy: null, nonce: null, digest: null, algorithm: null, data: null };
    if (line.has('data')) return { ...nothing, data: this.bytesOf(line.value('data'), stop) };
    if (line.has('digest')) {
      const read = hexadecimalString(line.value('digest')!);
      if ('bytes' in read) return { ...nothing, digest: read.bytes };
      this.say('invalid digest string');
      return stop([read.error]);
    }
    const node = parsedItem('TS_REQ', this.bytesOf(line.value('queryfile'), stop));
    if (isRefusal(node)) return stop(node);
    const { policy, nonce, imprint } = requestFrom(node);
    return { policy, nonce, digest: imprint.digest, algorithm: imprint.algorithm, data: null };
  }

  private trust(settings: PathParameters): TimestampTrust {
    const store = this.loadedOrFailed(trustStoreFrom(this.host, this.line, true));
    const files = (this.line.value('untrusted') ?? '').split(/,\s*|\s+/).filter((path) => path !== '');
    return { store, settings, untrusted: files.flatMap((path) => this.untrustedOf(path, settings.now)) };
  }

  private untrustedOf(path: string, now: number | null): readonly X509Certificate[] {
    const certificates = this.loadedOrFailed(loadCertificates(this.host, path, 'extra untrusted certs'));
    for (const certificate of certificates) {
      const { subjectNode, version, authority } = factsOf(certificate);
      const warn = (message: string): void => this.say(`Warning: certificate from '${path}' with subject '${compatibleName(subjectNode)}' ${message}`);
      if (now !== null && now > certificate.notAfter) warn('has expired');
      else if (now !== null && now < certificate.notBefore) warn('not yet valid');
      if (version > 1 && !authority) warn('is not a CA cert');
    }
    return certificates;
  }
}

export function runTs(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(TS_OPTIONS, argv, (path) => host.readErrno(path) === 'EISDIR');
  if (parsed.ok === false) return parsed.result.exitCode === 0 ? { ...parsed.result, stderr: `${parsed.result.stderr}${TYPICAL_USES}` } : parsed.result;
  return resultOf(() => new TimestampCommand(host, parsed.line).run());
}

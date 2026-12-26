import { children, der, parseDer, TAG } from '@/network/pki/der/Asn1';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import { encodeCertificate, subjectNameDerOf } from '@/network/pki/der/X509Der';
import { pemToCert, pemToCertChain, pemToPrivateKeyWithPassphrase } from '@/network/pki/pem';
import { publicKeyOf, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { factsOf } from '@/network/pki/validation/CertificateFacts';
import { purposeGrade } from '@/network/pki/validation/purposes';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { signingCertificate } from './EssCertificates';
import { bitString, ExtensionSyntaxError, parseValueList, UNKNOWN_OBJECT_NAME, type ListItem } from './ExtensionSyntax';
import { keySignatureAlgorithm, signedDigest } from './MessageSignature';
import { NO_SUPPORTED_DATA } from './KeyParameters';
import { LIBRARY, namedError } from './namedErrors';
import { configString, type ConfigFile } from './OpenSslConfig';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { keyMismatchErrors, noStartLine, openFailed, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import {
  algorithm, ATTRIBUTE, attribute, certificateIdentifier, digestIdentifier, digestOfAlgorithm, encodedSignedData, signedBytes, sortedAttributes, type SignedData,
} from './SignedData';
import { serialDigits, writtenSerial } from './SerialFile';
import { FAILURE } from './TimestampText';
import { encodedInfo, isRefusal, parsedItem, requestFrom, TIMESTAMP_CONTENT, type Accuracy, type TimestampInfo, type TimestampRequest, type TimestampResponse } from './TimestampStructures';

const NCONF_FILE = '../crypto/conf/conf_lib.c';
const MAXIMUM_PRECISION = 6;
const REJECTED = 2;

const confError = (reason: string, routine: string, line: number, data?: string): QueuedError => namedError(LIBRARY.ts, reason, routine, '../crypto/ts/ts_conf.c', line, data);
const signError = (reason: string, routine: string, line: number): QueuedError => namedError(LIBRARY.ts, reason, routine, '../crypto/ts/ts_rsp_sign.c', line);

const missingValue = (section: string, name: string): QueuedError => ({
  code: 0x0700006c, library: 'configuration file routines', routine: 'NCONF_get_string', reason: 'no value', file: NCONF_FILE, line: 315, data: `group=${section} name=${name}`,
});

class SetupFailure extends Error {}

export interface AuthorityOptions {
  readonly section: string | undefined;
  readonly engine: string | undefined;
  readonly signer: string | undefined;
  readonly key: string | undefined;
  readonly passPhrase: string | null;
  readonly chain: string | undefined;
  readonly policy: string | undefined;
  readonly digest: OpenSslDigest | null;
}

export interface Answer { readonly response: TimestampResponse | null; readonly errors: readonly QueuedError[]; readonly messages: readonly string[] }

interface Settings {
  readonly serialFile: string;
  readonly signer: X509Certificate;
  readonly chain: readonly X509Certificate[];
  readonly key: PkiPrivateKey;
  readonly digest: OpenSslDigest;
  readonly referenceDigest: OpenSslDigest;
  readonly policy: string;
  readonly policies: readonly string[];
  readonly digests: readonly OpenSslDigest[];
  readonly accuracy: Accuracy | null;
  readonly precision: number;
  readonly ordering: boolean;
  readonly names: boolean;
  readonly wholeChain: boolean;
}

export class TimestampAuthority {
  private readonly errors: QueuedError[] = [];

  private readonly messages: string[] = [];

  constructor(private readonly host: OpenSslHost, private readonly config: ConfigFile, private readonly options: AuthorityOptions) {}

  answer(query: Uint8Array): Answer {
    let response: TimestampResponse | null = null;
    try {
      response = this.respond(this.settings(), query);
    } catch (error) {
      if (!(error instanceof SetupFailure)) throw error;
    }
    return { response, errors: this.errors, messages: this.messages };
  }

  private stop(...errors: readonly QueuedError[]): never {
    this.errors.push(...errors);
    throw new SetupFailure();
  }

  private value(section: string, name: string): string | null {
    const found = configString(this.config, section, name);
    if (found === undefined) this.errors.push(missingValue(section, name));
    return found ?? null;
  }

  private required(section: string, name: string): string {
    return this.value(section, name) ?? this.stop(confError('cannot find config variable', 'ts_CONF_lookup_fail', 115, `${section}::${name}`));
  }

  private invalid(section: string, name: string): never {
    return this.stop(confError('var bad value', 'ts_CONF_invalid', 120, `${section}::${name}`));
  }

  private digestNamed(name: string, section: string, variable: string): OpenSslDigest {
    return findDigest(name) ?? this.invalid(section, variable);
  }

  private list(text: string, section: string, variable: string): readonly ListItem[] {
    try { return parseValueList(text); } catch (error) {
      if (!(error instanceof ExtensionSyntaxError)) throw error;
      this.errors.push(...error.queue);
      return this.invalid(section, variable);
    }
  }

  private flag(section: string, name: string): boolean {
    const value = this.value(section, name);
    if (value !== null && value !== 'yes' && value !== 'no') this.invalid(section, name);
    return value === 'yes';
  }

  private policyNamed(text: string, section: string, variable: string): string {
    const object = objectByText(text);
    if (object !== undefined) return object.oid;
    this.errors.push(UNKNOWN_OBJECT_NAME);
    return this.invalid(section, variable);
  }

  private read(path: string, failure: QueuedError): string {
    const errno = this.host.readErrno(path);
    return errno === null ? this.host.readFile(path) ?? '' : this.stop(...openFailed(path, 'r', errno), failure);
  }

  private settings(): Settings {
    const { options } = this;
    const section = options.section ?? this.required('tsa', 'default_tsa');
    const serialFile = this.required(section, 'serial');
    const engine = options.engine ?? this.value(section, 'crypto_device');
    if (engine !== null && engine !== 'builtin') {
      this.errors.push(confError('could not set engine', 'TS_CONF_set_default_engine', 186, `engine:${engine}`));
      this.invalid(section, 'crypto_device');
    }
    const signer = this.signerCertificate(options.signer ?? this.required(section, 'signer_cert'));
    const chainFile = options.chain ?? this.value(section, 'certs');
    const chain = chainFile === null ? [] : pemToCertChain(this.read(chainFile, confError('cannot load certificate', 'TS_CONF_load_certs', 90)));
    const key = this.signerKey(options.key ?? this.required(section, 'signer_key'));
    const digest = options.digest ?? this.digestNamed(this.required(section, 'signer_digest'), section, 'signer_digest');
    const referenceDigest = this.digestNamed(this.value(section, 'ess_cert_id_alg') ?? 'sha1', section, 'ess_cert_id_alg');
    const policy = this.policyNamed(options.policy ?? this.required(section, 'default_policy'), section, 'default_policy');
    const others = this.value(section, 'other_policies');
    const policies = others === null ? [] : this.list(others, section, 'other_policies').map(({ name, value }) => this.policyNamed(value ?? name, section, 'other_policies'));
    const digests = this.list(this.required(section, 'digests'), section, 'digests').map(({ name, value }) => this.digestNamed(value ?? name, section, 'digests'));
    if (digests.length === 0) this.invalid(section, 'digests');
    const accuracy = this.accuracy(section);
    const precision = Number.parseInt(configString(this.config, section, 'clock_precision_digits') ?? '0', 10) || 0;
    if (precision < 0 || precision > MAXIMUM_PRECISION) this.invalid(section, 'clock_precision_digits');
    return {
      serialFile, signer, chain, key, digest, referenceDigest, policy, policies, digests, accuracy, precision,
      ordering: this.flag(section, 'ordering'), names: this.flag(section, 'tsa_name'), wholeChain: this.flag(section, 'ess_cert_id_chain'),
    };
  }

  private signerCertificate(path: string): X509Certificate {
    const failure = confError('cannot load certificate', 'TS_CONF_load_cert', 58);
    const certificate = pemToCert(this.read(path, failure)) ?? this.stop(noStartLine('TRUSTED CERTIFICATE'), failure);
    if (purposeGrade('timestampsign', factsOf(certificate), false) !== 1) {
      this.stop(signError('invalid signer certificate purpose', 'TS_RESP_CTX_set_signer_cert', 163));
    }
    return certificate;
  }

  private signerKey(path: string): PkiPrivateKey {
    const failure = confError('cannot load private key', 'TS_CONF_load_key', 106);
    return pemToPrivateKeyWithPassphrase(this.read(path, failure), this.options.passPhrase) ?? this.stop(NO_SUPPORTED_DATA('PEM'), failure);
  }

  private accuracy(section: string): Accuracy | null {
    const text = this.value(section, 'accuracy');
    const found: Record<string, number> = { secs: 0, millisecs: 0, microsecs: 0 };
    for (const { name, value } of text === null ? [] : this.list(text, section, 'accuracy')) {
      if (!(name in found)) this.invalid(section, 'accuracy');
      if (value !== null) found[name] = Number.parseInt(value, 10) || 0;
    }
    const part = (name: string): number | null => (found[name] === 0 ? null : found[name]);
    const accuracy = { seconds: part('secs'), millis: part('millisecs'), micros: part('microsecs') };
    return accuracy.seconds === null && accuracy.millis === null && accuracy.micros === null ? null : accuracy;
  }

  private rejected(text: string, failure: number | null): TimestampResponse {
    this.errors.push(signError('response setup error', 'TS_RESP_create_response', 409));
    return { status: { status: REJECTED, texts: [text], failures: failure === null ? null : parseDer(bitString([failure])) }, token: null };
  }

  private respond(settings: Settings, query: Uint8Array): TimestampResponse {
    const node = parsedItem('TS_REQ', query);
    if (isRefusal(node)) {
      this.errors.push(...node);
      return this.rejected('Bad request format or system error.', FAILURE.badDataFormat);
    }
    const request = requestFrom(node);
    if (request.version !== 1) return this.rejected('Bad request version.', FAILURE.badRequest);
    const digest = digestOfAlgorithm(request.imprint.algorithm);
    if (digest === null || !settings.digests.includes(digest)) return this.rejected('Message digest algorithm is not supported.', FAILURE.badAlgorithm);
    const [, parameters] = children(parseDer(request.imprint.algorithm));
    if (parameters !== undefined && parameters.tag !== TAG.NULL) return this.rejected('Superfluous message digest parameter.', FAILURE.badAlgorithm);
    if (request.imprint.digest.length !== digest.hash.digestSize) return this.rejected('Bad message digest.', FAILURE.badDataFormat);
    const policy = request.policy === null ? settings.policy : [settings.policy, ...settings.policies].find((accepted) => accepted === request.policy);
    if (policy === undefined) {
      this.errors.push(signError('unacceptable policy', 'ts_RESP_get_policy', 518));
      return this.rejected('Requested policy is not supported.', FAILURE.unacceptedPolicy);
    }
    const serial = this.nextSerial(settings.serialFile);
    if (serial === null) {
      this.errors.push(signError('tst info setup error', 'ts_RESP_create_tst_info', 594));
      return this.rejected('Error during serial number generation.', FAILURE.additionalInformationNotAvailable);
    }
    if (request.extensions.length > 0) return this.rejected('Unsupported extension.', FAILURE.unacceptedExtension);
    const info: TimestampInfo = {
      version: 1, policy, imprint: request.imprint, serial, time: this.time(settings.precision), accuracy: settings.accuracy, ordering: settings.ordering, nonce: request.nonce,
      authority: settings.names ? parseDer(der.explicit(4, subjectNameDerOf(settings.signer))) : null, extensions: [],
    };
    const token = this.token(settings, request, encodedInfo(info));
    return token === null ? this.rejected('Error during signature generation.', null) : { status: { status: 0, texts: [], failures: null }, token };
  }

  private time(precision: number): string {
    const now = this.host.now();
    const [whole] = new Date(now).toISOString().replace(/[-:T]/g, '').split('.');
    const digits = `${String(((now % 1000) + 1000) % 1000).padStart(3, '0')}000`.slice(0, precision).replace(/0+$/, '');
    return `${whole}${digits === '' ? '' : `.${digits}`}Z`;
  }

  private nextSerial(path: string): Uint8Array | null {
    const { host } = this;
    let serial = 1n;
    if (host.readErrno(path) !== null) {
      this.errors.length = 0;
      this.messages.push(`Warning: could not open file ${path} for reading, using serial number: 1`);
    } else {
      const read = writtenSerial(host.readFile(path) ?? '');
      if ('error' in read) {
        this.errors.push(read.error);
        this.messages.push(`unable to load number from ${path}`);
        return null;
      }
      serial = read.value + 1n;
    }
    const errno = host.writeErrno(path);
    if (errno !== null) this.errors.push(...openFailed(path, 'w', errno));
    if (errno !== null || !host.writeFile(path, `${serialDigits(serial)}\n`)) this.messages.push(`could not save serial number to ${path}`);
    return der.integer(serial);
  }

  private token({ signer, chain, key, digest, referenceDigest, wholeChain }: Settings, request: TimestampRequest, content: Uint8Array): Uint8Array | null {
    const refuse = (...errors: readonly QueuedError[]): null => { this.errors.push(...errors); return null; };
    if (publicKeyOf(key).material !== signer.publicKey.material) {
      return refuse(...keyMismatchErrors(signer.publicKey, key), signError('private key does not match certificate', 'ts_RESP_sign', 689));
    }
    const signatureAlgorithm = keySignatureAlgorithm(key, digest);
    if (signatureAlgorithm === null) return refuse(signError('pkcs7 add signature error', 'ts_RESP_sign', 722));
    const reference = referenceDigest.name === 'sha1' ? ATTRIBUTE.signingCertificate : ATTRIBUTE.signingCertificateV2;
    const attributes = sortedAttributes([
      attribute(ATTRIBUTE.contentType, der.oid(TIMESTAMP_CONTENT)), attribute(ATTRIBUTE.signingTime, der.time(this.host.now())),
      attribute(reference, signingCertificate(signer, referenceDigest, wholeChain ? chain : [], false)), attribute(ATTRIBUTE.messageDigest, der.octetString(digest.hash.digest(content))),
    ]);
    const signed = signedDigest(key, digest, signedBytes(attributes), digest.label, (length) => this.host.randomBytes(length));
    if (signed.ok === false) return refuse(...signed.errors, signError('ts datasign', 'ts_RESP_sign', 767));
    const digestAlgorithm = algorithm(digestIdentifier(digest), der.null());
    const data: SignedData = {
      version: 3, digestAlgorithms: [digestAlgorithm], contentType: TIMESTAMP_CONTENT, content, lists: null,
      certificates: request.wantsCertificate ? [signer, ...chain].map(encodeCertificate) : [],
      signers: [{
        version: 1, identifier: certificateIdentifier(signer), digestAlgorithm, signedAttributes: attributes, signatureAlgorithm, signature: signed.signature, unsignedAttributes: null,
      }],
    };
    return encodedSignedData(data, content, 'pkcs7');
  }
}

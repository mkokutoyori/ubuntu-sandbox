import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { DerError } from '@/network/pki/der/Asn1';
import { certToPem } from '@/network/pki/pem';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { PathValidation, type PathParameters, type PathResult } from '@/network/pki/validation/PathValidation';
import { VERIFY_ERROR } from '@/network/pki/validation/verificationErrors';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { readDerElement } from './Asn1Dump';
import { CommandSession } from './CommandSession';
import { interruptedMultipart, readMessage, UNDECODABLE_STRUCTURE, type LineTreatment, type MessageStyle, multipartMessage, opaqueMessage } from './MimeMessage';
import { contentCipherNamed, type ContentCipher } from './ContentEncryption';
import { UNKNOWN_OBJECT_NAME } from './ExtensionSyntax';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { noStartLine, openFailed, printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText, type FileMode, type OutputTarget } from './OpenSslIo';
import { loadCertificate, loadCertificates, loadPrivateKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import type { CommandLine } from './OpenSslOptions';
import { notDecodable } from './OpenSslPkcs7';
import { trustStoreFrom, type TrustStore } from './OpenSslTrust';
import { pathParametersFrom, policiesText } from './OpenSslVerificationOptions';
import { armouredStructure, pemContentInfo, readContentInfo, type ContentInfo } from './Pkcs7Structure';

export type MessageFormat = 'SMIME' | 'PEM' | 'DER' | 'BINARY';

export interface SignerFiles { readonly certificate: string; readonly key: string }

export interface StructureKind { readonly item: string; readonly label: 'PKCS7' | 'CMS'; readonly pemLabels: readonly string[] }

export interface ReceivedMessage { readonly info: ContentInfo; readonly content: Uint8Array | null }

export class ProcessingFailure extends Error {
  constructor(readonly errors: readonly QueuedError[]) { super('processing failure'); }
}

export class SignatureFailure extends ProcessingFailure {
  constructor(readonly causes: readonly QueuedError[], completion: QueuedError) { super([...causes, completion]); }
}

const EMPTY_STORE: TrustStore = { certificates: [], lists: [] };

export abstract class MessageCommand extends CommandSession {
  protected output = '';

  protected target: OutputTarget | null = null;

  private passPhrase: string | null = null;

  constructor(protected readonly host: OpenSslHost, protected readonly line: CommandLine) { super(); }

  protected abstract readonly structureKind: StructureKind;

  protected usage(...messages: readonly string[]): never {
    return this.refuse(...messages, `${this.line.prog}: Use -help for summary.`);
  }

  protected failed(status: number, messages: readonly string[], errors: readonly QueuedError[] = []): OpenSslResult {
    this.say(...messages, ...(errors.length === 0 ? [] : [printErrors(this.host, errors)]));
    return this.finished(status);
  }

  protected finished(status = 0): OpenSslResult {
    const stderr = this.messages.join('\n');
    const result = this.target === null ? { output: this.output, stderr, exitCode: status } : finishWith(this.host, this.target, this.output, stderr, status);
    return { ...result, raw: true };
  }

  protected format(name: string): MessageFormat {
    const given = this.line.value(name) ?? 'SMIME';
    return /^[dD]/.test(given) ? 'DER' : /^[pP]/.test(given) ? 'PEM' : 'SMIME';
  }

  protected digestOption(): OpenSslDigest | null {
    const name = this.line.value('md');
    if (name === undefined) return null;
    return findDigest(name) ?? this.unknownAlgorithm(`${this.line.prog}: Unknown option or message digest: ${name}`);
  }

  protected cipherOption(name: string | null): ContentCipher | null {
    if (name === null) return null;
    return contentCipherNamed(name) ?? this.unknownAlgorithm(`${this.line.prog}: Unknown cipher: ${name}`);
  }

  protected unknownAlgorithm(message: string): never {
    return this.usage(message);
  }

  protected readPassPhrase(): void {
    const argument = this.line.value('passin');
    const read = passPhraseSource(this.host, argument);
    if (read.ok === false) this.refuse(passPhraseFailure(this.host, argument!, 'Error getting password', read.error));
    else this.passPhrase = read.value;
  }

  protected certificate(path: string, description: string): X509Certificate {
    return this.obtained(loadCertificate(this.host, path, description));
  }

  protected certificateFile(description: string): readonly X509Certificate[] {
    const path = this.line.value('certfile');
    return path === undefined ? [] : this.obtained(loadCertificates(this.host, path, description));
  }

  protected signingKey(path: string): PkiPrivateKey {
    return this.obtained(loadPrivateKey(this.host, path, this.passPhrase, 'signing key'));
  }

  protected input(mode: FileMode): Uint8Array {
    return fileTextToBytes(this.obtained(readInputText(this.host, this.line.value('in'), mode)));
  }

  protected openOutput(mode: FileMode): void {
    const target = { path: this.line.value('out'), mode };
    const refusal = outputRefusal(this.host, target);
    if (refusal !== null) this.refuse(refusal);
    this.target = target;
  }

  protected received(format: MessageFormat, message: Uint8Array, treatment: LineTreatment, failure: string): ReceivedMessage {
    const refuse = (errors: readonly QueuedError[]): never => this.refuse(failure, printErrors(this.host, errors));
    const undecodable = notDecodable(this.structureKind.item);
    const parsed = (structure: Uint8Array, wrapping: readonly QueuedError[] = []): ContentInfo => {
      try {
        const info = readContentInfo(structure);
        this.checkStructure(info);
        return info;
      } catch (error) {
        if (error instanceof DerError || error instanceof TypeError) return refuse([...undecodable, ...wrapping]);
        throw error;
      }
    };
    if (format === 'DER') {
      const read = readDerElement(message);
      return { info: 'errors' in read ? refuse(read.errors) : parsed(read.element), content: null };
    }
    if (format === 'PEM') {
      const structure = pemContentInfo(bytesToFileText(message), this.structureKind.pemLabels);
      return { info: structure === null ? refuse([noStartLine(this.structureKind.label)]) : parsed(structure), content: null };
    }
    const read = readMessage(message, treatment);
    if ('errors' in read) return refuse(read.errors);
    const { structure, content, unreadable } = read.value;
    return { info: parsed(structure, [UNDECODABLE_STRUCTURE, unreadable]), content };
  }

  protected abstract checkStructure(info: ContentInfo): void;

  protected contentFile(): Uint8Array | null {
    const path = this.line.value('content');
    if (path === undefined) return null;
    const errno = this.host.readErrno(path);
    if (errno !== null) return this.refuse(`Can't read content file ${path}`, printErrors(this.host, openFailed(path, 'rb', errno)));
    return fileTextToBytes(this.host.readFile(path) ?? '');
  }

  protected signerFiles(misplacedKey: () => never): { readonly signers: readonly SignerFiles[]; readonly pending: { readonly certificate?: string; readonly key?: string } } {
    const signers: SignerFiles[] = [];
    let certificate: string | undefined;
    let key: string | undefined;
    for (const [name, value] of this.line.inOrder()) {
      if (name === 'signer') {
        if (certificate !== undefined) { signers.push({ certificate, key: key ?? certificate }); key = undefined; }
        certificate = value;
      } else if (name === 'inkey') {
        if (key !== undefined) {
          if (certificate === undefined) misplacedKey();
          else signers.push({ certificate, key });
          certificate = undefined;
        }
        key = value;
      }
    }
    return { signers, pending: { certificate, key } };
  }

  protected completeSigners(misplacedKey: () => never): readonly SignerFiles[] {
    const { signers, pending: { certificate, key } } = this.signerFiles(misplacedKey);
    if (key !== undefined && certificate === undefined) this.usage('Illegal -inkey without -signer');
    const complete = certificate === undefined ? signers : [...signers, { certificate, key: key ?? certificate }];
    return complete.length === 0 ? this.usage('No signer certificate specified') : complete;
  }

  protected pathSettings(refuse: (message: string, errors: string) => never): PathParameters {
    const settings = pathParametersFrom(this.line, this.host.now());
    if (settings.ok === false) {
      const unknownPolicy = settings.error.includes('Invalid Policy') && !/^\d/.test(this.line.value('policy') ?? '');
      return refuse(settings.error, unknownPolicy ? printErrors(this.host, [UNKNOWN_OBJECT_NAME]) : '');
    }
    return { ...settings.value, purpose: settings.value.purpose ?? 'smimesign' };
  }

  protected trust(): TrustStore {
    return this.obtained(trustStoreFrom(this.host, this.line)) ?? EMPTY_STORE;
  }

  protected validatedPath(
    certificate: X509Certificate, store: TrustStore, untrusted: readonly X509Certificate[], lists: readonly CertificateRevocationList[], settings: PathParameters,
  ): PathResult {
    return new PathValidation(certificate, { store: store.certificates, untrusted, lists: [...lists, ...store.lists] }, settings, ({ kind, error, policy }) => {
      const reported = kind === 'policy' ? error === VERIFY_ERROR.OK : error === VERIFY_ERROR.NO_EXPLICIT_POLICY;
      if (reported) this.say(...policiesText(policy));
      return kind !== 'failure';
    }).validate();
  }

  protected writeCertificates(path: string, certificates: readonly X509Certificate[]): readonly QueuedError[] | null {
    const errno = this.host.writeErrno(path);
    if (errno !== null) return openFailed(path, 'w', errno);
    this.host.writeFile(path, certificates.map(certToPem).join(''));
    return null;
  }

  protected style(prefix: MessageStyle['prefix']): MessageStyle {
    return { prefix, eol: this.line.has('crlfeol') ? '\r\n' : '\n' };
  }

  protected interruptedMessage(style: MessageStyle, content: Uint8Array, digests: readonly string[]): string {
    return this.mailHeaders(style) + bytesToFileText(interruptedMultipart(content, digests, style, (length) => this.host.randomBytes(length)));
  }

  protected mailHeaders({ eol }: MessageStyle): string {
    return [['to', 'To'], ['from', 'From'], ['subject', 'Subject']]
      .map(([option, title]) => (this.line.has(option) ? `${title}: ${this.line.value(option)}${eol}` : '')).join('');
  }

  protected writtenStructure(format: MessageFormat, structure: Uint8Array): string {
    return format === 'DER' ? bytesToFileText(structure) : armouredStructure(structure, this.structureKind.label);
  }

  protected writtenMessage(
    style: MessageStyle, structure: Uint8Array, kind: string | null, detached: { readonly content: Uint8Array; readonly digests: readonly string[] } | null,
  ): string {
    const message = detached === null
      ? opaqueMessage(structure, kind, style) : multipartMessage(detached.content, structure, detached.digests, style, (length) => this.host.randomBytes(length));
    return bytesToFileText(message);
  }
}

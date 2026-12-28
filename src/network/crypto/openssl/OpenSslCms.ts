import { bytesToFileText, equalBytes, fileTextToBytes } from '@/crypto/encoding';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { children, der, parseDer, type DerNode } from '@/network/pki/der/Asn1';
import { nameStyleFrom, type NamePrintingStyle, ONE_LINE_NAME, COMPATIBLE_NAME } from '@/network/pki/der/NamePrinting';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import type { PathParameters } from '@/network/pki/validation/PathValidation';
import { verifyErrorText } from '@/network/pki/validation/verificationErrors';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { asn1ItemText } from './Asn1ItemPrint';
import { cmsError, INVALID_CIPHER_KEY_LENGTH, UNSUPPORTED_CONTENT_CIPHER } from './CmsErrors';
import { RECEIPT_CONTENT, receiptFor, receiptProblem, receiptRequest, receiptRequestLines, signedMessageDigest, type ReceiptPolicy } from './CmsReceipts';
import {
  certificateRecipient, CMS_FINAL_LIBRARY, envelopeVersion, passwordRecipient, recoveredByPassword, recoveredByPrivateKey, recoveredBySharedKey, sharedKeyRecipient,
  type Recovery,
} from './CmsRecipients';
import {
  attributeSignatureErrors, cmsDigestAlgorithm, contentSignatureErrors, emptySignedData, KeyOptionFailure, withSigner, type SignerRequest,
} from './CmsSigning';
import { CommandRefusal, resultOf } from './CommandSession';
import { cipherAlgorithm, cipherFrom, cipherIdentifier, contentCipherNamed, openedContent, providerRefusal, sealedContent, type ContentCipher } from './ContentEncryption';
import {
  AUTHENTICATED_ENVELOPE, encodedEncryptedData, encodedEnvelopedData, encryptedBodyFrom, envelopedDataFrom, type EncryptedBody, type EnvelopedData,
} from './EnvelopedData';
import { hexadecimalString } from './HexadecimalText';
import { UNKNOWN_OBJECT_NAME } from './ExtensionSyntax';
import { MessageCommand, ProcessingFailure, SignatureFailure, type MessageFormat, type SignerFiles, type StructureKind } from './MessageCommand';
import { dataMessage, encapsulatedContent, messageSequence, messageWrapper, writtenPieces, type EncodedContent } from './MessageEncoding';
import { CMS_OPTIONS } from './MessageOptionTables';
import { DEFAULT_MESSAGE_DIGEST } from './MessageSignature';
import { canonicalContent, withoutTextHeaders, type LineTreatment } from './MimeMessage';
import { opensslCipherNamed, type OpenSslCipher } from './OpenSslCiphers';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { fetchUnsupported, openFailed, printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { parseCommandLine } from './OpenSslOptions';
import type { TrustStore } from './OpenSslTrust';
import { CONTENT_TYPE, embeddedCredentials, type ContentInfo } from './Pkcs7Structure';
import { ATTRIBUTE, attribute, digestOfAlgorithm, encodedSignedData, identifies, includedCertificates, signedDataFrom, type SignedData } from './SignedData';
import { objectByText } from '@/network/pki/der/objectIdentifiers';

const OPERATIONS = [
  'encrypt', 'decrypt', 'sign', 'verify', 'resign', 'sign_receipt', 'verify_receipt', 'digest_create', 'digest_verify', 'compress', 'uncompress',
  'EncryptedData_encrypt', 'EncryptedData_decrypt', 'data_create', 'data_out', 'cmsout',
] as const;

type Operation = (typeof OPERATIONS)[number];

const SIGNER_OPERATIONS: ReadonlySet<Operation> = new Set(['sign', 'resign']);
const READING_OPERATIONS: ReadonlySet<Operation> = new Set([
  'decrypt', 'verify', 'resign', 'sign_receipt', 'verify_receipt', 'digest_verify', 'uncompress', 'EncryptedData_decrypt', 'data_out', 'cmsout',
]);
const WRITING_OPERATIONS: ReadonlySet<Operation> = new Set([
  'encrypt', 'sign', 'resign', 'sign_receipt', 'digest_create', 'compress', 'EncryptedData_encrypt', 'data_create', 'cmsout',
]);
const NAMED_WRAPS: readonly string[] = ['aes128-wrap', 'aes192-wrap', 'aes256-wrap', 'des3-wrap'];
const ASCII_TEXT_CONTENT = '1.2.840.113549.1.9.16.1.27';
const COMPRESSED_CONTENT = '1.2.840.113549.1.9.16.1.9';
const RETCODE_BASE = 32;

const smimeError = (reason: string, routine: string, line: number, data?: string): QueuedError => cmsError(reason, routine, 'cms_smime', line, data);
const NO_CONTENT = smimeError('no content', 'check_content', 83);
const INTERRUPTED_STATUS = 6;

class InterruptedOutput extends ProcessingFailure {}

const TEXT_ERROR = smimeError('smime text error', 'cms_copy_content', 65);
const NOT_SIGNED = cmsError('content type not signed data', 'cms_get0_signed', 'cms_sd', 30);
const UNSUPPORTED_COMPRESSION = 'unsupported compression algorithm';

interface OptionState {
  readonly secretKey: Uint8Array | null;
  readonly secretKeyIdentifier: Uint8Array | null;
  readonly contentType: string | null;
  readonly names: NamePrintingStyle | null;
  readonly recipients: readonly X509Certificate[];
  readonly recipientFile: string | null;
  readonly keyOptions: ReadonlyMap<number, readonly string[]>;
}

interface DigestedData { readonly digest: OpenSslDigest | null; readonly content: Uint8Array | null; readonly value: Uint8Array }

class CmsCommand extends MessageCommand {
  protected readonly structureKind: StructureKind = { item: 'CMS_ContentInfo', label: 'CMS', pemLabels: ['CMS', 'PKCS7', 'CERTIFICATE'] };

  private lastVerifyError = 0;

  run(): OpenSslResult {
    const { line } = this;
    const operation = line.lastOf(OPERATIONS) as Operation | undefined;
    const misplacedKey = (): never => this.refuse('Illegal -inkey without -signer');
    const { signers, pending } = this.signerFiles(misplacedKey);
    const state = this.optionState();
    const settings = this.pathSettings((message, errors) => this.refuse(message, errors));
    const digest = this.digestOption();
    const cipher = this.cipherOption(line.unknown);
    const wrap = this.wrapOption();
    this.checkCombinations(operation, signers.length > 0);
    const signing = operation !== undefined && SIGNER_OPERATIONS.has(operation);
    const files = signing ? this.completeSigners(misplacedKey) : [];
    if (operation === 'decrypt' && state.recipientFile === null && pending.key === undefined && state.secretKey === null && !line.has('pwri_password')) {
      this.usage('No recipient certificate or key specified');
    }
    if (operation === 'encrypt' && line.rest.length === 0 && state.secretKey === null && !line.has('pwri_password') && state.recipients.length === 0) {
      this.usage('No recipient(s) certificate(s) specified');
    }
    if (operation === undefined) return this.usage('No operation option (-encrypt|-decrypt|-sign|-verify|...) specified.');
    this.readPassPhrase();
    this.exitStatus = 2;
    if (!signing && line.has('nodetach')) this.say('Warning: -nodetach option is ignored for non-signing operation');
    if (!READING_OPERATIONS.has(operation) && line.has('content')) this.say('Warning: -contfile option is ignored for the given operation');
    try {
      return this.performed(operation, { state, settings, digest, cipher, wrap, files, pending });
    } catch (error) {
      if (error instanceof KeyOptionFailure) return this.failed(3, [`parameter error "${error.option}"`], error.errors);
      if (error instanceof ProcessingFailure) return this.failed(3, [], error.errors);
      throw error;
    }
  }

  protected override unknownAlgorithm(message: string): never {
    const name = message.slice(message.lastIndexOf(': ') + 2);
    return this.refuse(message, printErrors(this.host, [fetchUnsupported(`${name} : 0`, '<null>')]));
  }

  protected checkStructure(info: ContentInfo): void {
    switch (info.type) {
      case CONTENT_TYPE.signed: signedDataFrom(info.content!); break;
      case CONTENT_TYPE.enveloped: case AUTHENTICATED_ENVELOPE: envelopedDataFrom(info.content!, info.type === AUTHENTICATED_ENVELOPE); break;
      case CONTENT_TYPE.encrypted: encryptedBodyFrom(children(info.content!)[1]); break;
      default: break;
    }
  }

  private performed(operation: Operation, context: {
    readonly state: OptionState; readonly settings: PathParameters; readonly digest: OpenSslDigest | null; readonly cipher: ContentCipher | null;
    readonly wrap: OpenSslCipher | null; readonly files: readonly SignerFiles[]; readonly pending: { readonly certificate?: string; readonly key?: string };
  }): OpenSslResult {
    const { state, settings, digest, cipher, files, pending } = context;
    switch (operation) {
      case 'encrypt': return this.encrypt(cipher ?? contentCipherNamed('des-ede3-cbc')!, state, context.wrap, pending.key);
      case 'decrypt': return this.decrypt(state, pending.key);
      case 'sign': return this.sign(files, digest, state);
      case 'resign': return this.resign(files, digest, state);
      case 'verify': return this.verify(settings, pending.certificate);
      case 'sign_receipt': return this.signReceipt(pending.certificate, pending.key);
      case 'verify_receipt': return this.verifyReceipt(settings);
      case 'digest_create': return this.createDigest(digest ?? findDigest('sha1')!);
      case 'digest_verify': return this.verifyDigest();
      case 'compress': return this.compress();
      case 'uncompress': return this.uncompress();
      case 'EncryptedData_encrypt': return this.encryptData(cipher, state.secretKey);
      case 'EncryptedData_decrypt': return this.decryptData(state.secretKey);
      case 'data_create': return this.createData();
      case 'data_out': return this.copyData();
      case 'cmsout': return this.printMessage(state.names);
    }
  }

  private optionState(): OptionState {
    const { line } = this;
    let secretKey: Uint8Array | null = null;
    let secretKeyIdentifier: Uint8Array | null = null;
    let contentType: string | null = null;
    let operation: string | null = null;
    let recipientFile: string | null = null;
    let [signerSeen, keySeen, complete] = [false, false, 0];
    const recipients: X509Certificate[] = [];
    const keyOptions = new Map<number, string[]>();
    for (const [name, value] of line.inOrder()) {
      if ((OPERATIONS as readonly string[]).includes(name)) operation = name;
      switch (name) {
        case 'secretkey':
          if (secretKey !== null) this.usage(`Invalid key (supplied twice) ${value}`);
          secretKey = this.hexadecimal(value, `Invalid key ${value}`);
          break;
        case 'secretkeyid':
          if (secretKeyIdentifier !== null) this.usage(`Invalid id (supplied twice) ${value}`);
          secretKeyIdentifier = this.hexadecimal(value, `Invalid id ${value}`, 'cms: Use -help for summary.');
          break;
        case 'econtent_type': {
          if (contentType !== null) this.usage(`Invalid OID (supplied twice) ${value}`);
          const object = objectByText(value);
          if (object === undefined) this.refuse(`Invalid OID ${value}`, 'cms: Use -help for summary.', printErrors(this.host, [UNKNOWN_OBJECT_NAME]));
          else contentType = object.oid;
          break;
        }
        case 'recip':
          if (operation === 'encrypt') recipients.push(this.certificate(value, 'recipient certificate file'));
          else recipientFile = value;
          break;
        case 'signer':
          if (signerSeen) { complete++; keySeen = false; }
          signerSeen = true;
          break;
        case 'inkey':
          if (keySeen) { complete++; signerSeen = false; }
          keySeen = true;
          break;
        case 'keyopt': {
          const index = operation === 'encrypt' ? recipients.length - 1 : complete + (signerSeen || keySeen ? 0 : -1);
          if (index < 0) this.usage('No key specified');
          keyOptions.set(index, [...(keyOptions.get(index) ?? []), value]);
          break;
        }
        default: break;
      }
    }
    const names = line.has('nameopt') ? nameStyleFrom(line.values('nameopt')) : ONE_LINE_NAME;
    if (names === null) this.usage();
    return { secretKey, secretKeyIdentifier, contentType, names, recipients, recipientFile, keyOptions };
  }

  private hexadecimal(text: string, ...refusal: readonly string[]): Uint8Array {
    const read = hexadecimalString(text);
    return 'error' in read ? this.refuse(...refusal, printErrors(this.host, [read.error])) : read.bytes;
  }

  private wrapOption(): OpenSslCipher | null {
    const last = this.line.lastOf(['wrap', ...NAMED_WRAPS]);
    if (last === undefined) return null;
    const name = last === 'wrap' ? this.line.value('wrap')! : last;
    return opensslCipherNamed(name) ?? this.unknownAlgorithm(`cms: Unknown cipher: ${name}`);
  }

  private receiptPolicy(): ReceiptPolicy {
    const tier = this.line.lastOf(['receipt_request_all', 'receipt_request_first']);
    return {
      to: this.line.values('receipt_request_to'), from: this.line.values('receipt_request_from'),
      tier: tier === undefined ? -1 : tier === 'receipt_request_all' ? 0 : 1,
    };
  }

  private checkCombinations(operation: Operation | undefined, severalSigners: boolean): void {
    const { line } = this;
    const { to, from, tier } = this.receiptPolicy();
    const signing = operation !== undefined && SIGNER_OPERATIONS.has(operation);
    if ((tier !== -1 || from.length > 0) && to.length === 0) this.usage('No Signed Receipts Recipients');
    if (!signing && to.length + from.length > 0) this.usage('Signed receipts only allowed with -sign');
    if (!signing && severalSigners) this.usage('Multiple signers or keys not allowed');
    if (!line.has('cades')) return;
    if (line.has('noattr')) this.usage('Incompatible options: CAdES requires signed attributes');
    if (operation === 'verify' && ['noverify', 'no_attr_verify', 'nosigs'].some((name) => line.has(name))) {
      this.usage('Incompatible options: CAdES validation requires certs and signed attributes validations');
    }
  }

  private treatment(): LineTreatment {
    const { line } = this;
    return { binary: line.has('binary'), text: line.has('text'), asciiLines: line.has('asciicrlf') };
  }

  private streaming(): boolean {
    return (this.line.lastOf(['stream', 'indef', 'noindef']) ?? 'noindef') !== 'noindef';
  }

  private content(): Uint8Array {
    return canonicalContent(this.input(this.line.has('binary') ? 'binary' : 'text'), this.treatment());
  }

  private message(): { readonly info: ContentInfo; readonly content: Uint8Array | null } {
    const format = this.format('inform');
    const { info, content } = this.received(
      format, this.input(format === 'DER' ? 'binary' : 'text'), { binary: this.line.has('binary'), crlfLines: this.line.has('crlfeol') }, 'Error reading SMIME Content Info',
    );
    const supplied = this.contentFile() ?? content;
    const certificates = this.line.value('certsout');
    if (certificates !== undefined) {
      const errors = this.writeCertificates(certificates, includedCertificatesOf(info));
      if (errors !== null) {
        this.exitStatus = 5;
        this.refuse(`Error writing certs to ${certificates}`, printErrors(this.host, errors));
      }
    }
    return { info, content: supplied };
  }

  private openMessageOutput(operation: Operation): MessageFormat {
    const format = this.format('outform');
    const binary = this.line.has('binary') && !WRITING_OPERATIONS.has(operation);
    this.openOutput(binary || format === 'DER' ? 'binary' : 'text');
    return format;
  }

  private process(status: number, messages: readonly string[], work: () => void): OpenSslResult {
    try {
      work();
      return this.finished();
    } catch (error) {
      if (error instanceof InterruptedOutput) return this.failed(INTERRUPTED_STATUS, [], error.errors);
      if (error instanceof ProcessingFailure && !(error instanceof KeyOptionFailure)) return this.failed(status, messages, error.errors);
      if (error instanceof CommandRefusal) this.output = '';
      throw error;
    }
  }

  private write(
    format: MessageFormat, structure: Uint8Array, kind: string | null = null, detached: { readonly content: Uint8Array; readonly digests: readonly string[] } | null = null,
  ): void {
    const style = this.style('application/pkcs7-');
    this.output += format === 'SMIME' ? this.mailHeaders(style) + this.writtenMessage(style, structure, kind, detached) : this.writtenStructure(format, structure);
  }

  private random = (length: number): Uint8Array => this.host.randomBytes(length);

  private cipherRefusal(cipher: ContentCipher): readonly QueuedError[] | null {
    const failure = (reason: string, line: number): QueuedError => cmsError(reason, 'ossl_cms_EncryptedContent_init_bio', 'cms_enc', line);
    const missing = providerRefusal(cipher);
    if (missing !== null) return [missing, failure('cipher initialisation error', 78), CMS_FINAL_LIBRARY];
    return cipherIdentifier(cipher) === null ? [UNSUPPORTED_CONTENT_CIPHER, CMS_FINAL_LIBRARY] : null;
  }

  private encrypt(cipher: ContentCipher, state: OptionState, wrap: OpenSslCipher | null, keyFile: string | undefined): OpenSslResult {
    const { line } = this;
    if (state.secretKey !== null && state.secretKeyIdentifier === null) this.refuse('No secret key id');
    const certificates = [...state.recipients, ...line.rest.map((path) => this.certificate(path, 'recipient certificate file'))];
    this.certificateFile('certificate file');
    const originator = line.has('originator') ? this.certificate(line.value('originator')!, 'originator certificate file') : null;
    const key = keyFile === undefined ? null : this.signingKey(keyFile);
    const content = this.content();
    const format = this.openMessageOutput('encrypt');
    return this.process(3, [], () => {
      const contentKey = this.random(cipher.keyLength);
      const recipients = certificates.map((certificate, index) => certificateRecipient({
        certificate, keyOptions: state.keyOptions.get(index) ?? [], byKeyIdentifier: line.has('keyid'), wrap, originator: { certificate: originator, key },
      }, cipher, contentKey, this.random));
      if (state.secretKey !== null) recipients.push(sharedKeyRecipient(state.secretKey, state.secretKeyIdentifier!)(contentKey));
      if (line.has('pwri_password')) recipients.push(passwordRecipient(line.value('pwri_password')!, cipher, this.random)(contentKey));
      const refusal = this.cipherRefusal(cipher);
      if (refusal !== null) throw new ProcessingFailure(refusal);
      const iv = this.random(cipher.ivLength);
      const sealed = sealedContent(cipher, contentKey, iv, content);
      const data: EnvelopedData = {
        version: cipher.authenticated ? 0 : envelopeVersion(recipients), originatorInfo: null, recipients, contentType: CONTENT_TYPE.data,
        algorithm: cipherAlgorithm(cipher, iv), ciphertext: null, attributes: null, tag: cipher.authenticated ? sealed.tag : null,
      };
      this.write(format, encodedEnvelopedData(data, this.streaming() ? sealed.streamed : sealed.ciphertext), cipher.authenticated ? null : 'enveloped-data');
    });
  }

  private decrypt(state: OptionState, keyFile: string | undefined): OpenSslResult {
    const { line } = this;
    this.certificateFile('certificate file');
    const certificate = state.recipientFile === null ? null : this.certificate(state.recipientFile, 'recipient certificate file');
    const peer = line.has('originator') ? this.certificate(line.value('originator')!, 'originator certificate file') : null;
    const path = keyFile ?? state.recipientFile;
    const key = path === null ? null : this.signingKey(path);
    const { info, content } = this.message();
    this.openMessageOutput('decrypt');
    const authenticated = info.type === AUTHENTICATED_ENVELOPE;
    const data = info.type === CONTENT_TYPE.enveloped || authenticated ? envelopedDataFrom(info.content!, authenticated) : null;
    let recovered: Uint8Array | null = null;
    const errors: QueuedError[] = [];
    if (line.has('debug_decrypt')) errors.push(...(data === null ? [smimeError('type not enveloped data', 'CMS_decrypt', 850)] : []));
    const steps: readonly (readonly [string, () => Recovery | null])[] = [
      ['secret key', () => (state.secretKey === null ? null : recoveredBySharedKey(data, state.secretKey, state.secretKeyIdentifier))],
      ['private key', () => (key === null ? null : recoveredByPrivateKey(data, { key, certificate, peer, verbose: line.has('debug_decrypt') }))],
      ['password', () => (line.has('pwri_password') ? recoveredByPassword(data, line.value('pwri_password')!) : null)],
    ];
    for (const [means, attempt] of steps) {
      const outcome = attempt();
      if (outcome === null) continue;
      if ('errors' in outcome) return this.failed(4, [`Error decrypting CMS using ${means}`], [...errors, ...outcome.errors]);
      recovered = outcome.key ?? recovered;
    }
    return this.process(4, ['Error decrypting CMS structure'], () => {
      if (data === null) throw new ProcessingFailure([smimeError('type not enveloped data', 'CMS_decrypt', 850)]);
      this.writeOpened(data, recovered, content ?? data.ciphertext, data.tag);
    });
  }

  private writeOpened(body: EncryptedBody, recovered: Uint8Array | null, ciphertext: Uint8Array | null, tag: Uint8Array | null): void {
    if (ciphertext === null) throw new ProcessingFailure([NO_CONTENT]);
    const read = cipherFrom(body.algorithm);
    const failure = (reason: string, line: number): QueuedError => cmsError(reason, 'ossl_cms_EncryptedContent_init_bio', 'cms_enc', line);
    if (read === null) throw new ProcessingFailure([failure('unknown cipher', 72)]);
    const { chosen, iv } = read;
    const missing = providerRefusal(chosen);
    if (missing !== null) throw new ProcessingFailure([missing, failure('cipher initialisation error', 78)]);
    if (iv === null || iv.length !== chosen.ivLength) throw new ProcessingFailure([failure('cipher parameter initialisation error', 93)]);
    const key = recovered !== null && recovered.length === chosen.keyLength ? recovered : this.random(chosen.keyLength);
    const { data, errors } = openedContent(chosen, key, iv, ciphertext, tag ?? new Uint8Array(0));
    if (errors !== null) {
      if (!this.line.has('text')) this.output += bytesToFileText(data);
      throw new ProcessingFailure(errors);
    }
    this.output += bytesToFileText(this.shownContent(data));
  }

  private shownContent(content: Uint8Array): Uint8Array {
    if (!this.line.has('text')) return content;
    const text = withoutTextHeaders(content);
    if ('errors' in text) throw new ProcessingFailure([...text.errors, TEXT_ERROR]);
    return text.value;
  }

  private signerRequest({ certificate, key }: SignerFiles, digest: OpenSslDigest | null, keyOptions: readonly string[], extra: readonly Uint8Array[]): SignerRequest {
    const { line } = this;
    return {
      certificate: this.certificate(certificate, 'signer certificate'), key: this.signingKey(key), digest, keyOptions, byKeyIdentifier: line.has('keyid'),
      withoutAttributes: line.has('noattr'), withoutCapabilities: line.has('nosmimecap'), withoutCertificate: line.has('nocerts'), advanced: line.has('cades'),
      extraAttributes: extra,
    };
  }

  private sign(files: readonly SignerFiles[], digest: OpenSslDigest | null, state: OptionState): OpenSslResult {
    const { line } = this;
    const others = this.certificateFile('certificate file');
    const content = this.content();
    const format = this.openMessageOutput('sign');
    return this.process(3, [], () => {
      const policy = this.receiptPolicy();
      const extra = policy.to.length === 0 ? [] : [attribute(ATTRIBUTE.receiptRequest, receiptRequest(policy, this.random))];
      let data = emptySignedData(state.contentType ?? (line.has('asciicrlf') ? ASCII_TEXT_CONTENT : CONTENT_TYPE.data), others);
      const context = { now: this.host.now(), random: this.random };
      const detached = !line.has('nodetach');
      const multipart = detached && format === 'SMIME';
      try {
        files.forEach((names, index) => { data = withSigner(data, this.signerRequest(names, digest, state.keyOptions.get(index) ?? [], extra), { content }, context); });
      } catch (error) {
        if (!(error instanceof SignatureFailure) || !multipart) throw error;
        this.output = this.interruptedMessage(this.style('application/pkcs7-'), content, [digest?.name ?? DEFAULT_MESSAGE_DIGEST]);
        throw new InterruptedOutput(error.causes);
      }
      const streamed = this.streaming() && !multipart;
      const structure = encodedSignedData(data, streamed ? { pieces: writtenPieces(content) } : detached ? null : content, 'cms');
      this.write(format, structure, messageKind(data), multipart ? { content, digests: digestNames(data) } : null);
    });
  }

  private resign(files: readonly SignerFiles[], digest: OpenSslDigest | null, state: OptionState): OpenSslResult {
    const { line } = this;
    this.certificateFile('certificate file');
    const { info, content } = this.message();
    const format = this.openMessageOutput('resign');
    return this.process(3, [], () => {
      if (info.type !== CONTENT_TYPE.signed) throw new ProcessingFailure([NOT_SIGNED]);
      let data = signedDataFrom(info.content!);
      const context = { now: this.host.now(), random: this.random };
      files.forEach((names, index) => { data = withSigner(data, this.signerRequest(names, digest, state.keyOptions.get(index) ?? [], []), { reused: true }, context); });
      const multipart = format === 'SMIME' && !line.has('nodetach') && content !== null;
      const written = multipart ? { content: canonicalContent(content, this.treatment()), digests: digestNames(data) } : null;
      this.write(format, encodedSignedData(data, data.content, 'cms'), messageKind(data), written);
    });
  }

  private verify(settings: PathParameters, signerOutput: string | undefined): OpenSslResult {
    const { line } = this;
    const others = this.certificateFile('certificate file');
    const { info, content } = this.message();
    this.openMessageOutput('verify');
    const store = this.trust();
    const title = line.has('cades') ? 'CAdES' : 'CMS';
    try {
      const { data, signers } = this.verified(info, content, { others, store, settings, silent: false });
      this.say(`${title} Verification successful`);
      if (signerOutput !== undefined) {
        const errors = this.writeCertificates(signerOutput, signers);
        if (errors !== null) return this.failed(5, [`Error writing signers to ${signerOutput}`], errors);
      }
      if (line.has('receipt_request_print')) this.say(...receiptRequestLines(data));
      return this.finished();
    } catch (error) {
      if (!(error instanceof ProcessingFailure)) throw error;
      return this.failed(line.has('verify_retcode') ? this.lastVerifyError + RETCODE_BASE : 4, [`${title} Verification failure`], error.errors);
    }
  }

  private verified(info: ContentInfo, supplied: Uint8Array | null, { others, store, settings, silent }: {
    readonly others: readonly X509Certificate[]; readonly store: TrustStore; readonly settings: PathParameters; readonly silent: boolean;
  }): { readonly data: SignedData; readonly signers: readonly X509Certificate[] } {
    const { line } = this;
    const refuse = (...errors: readonly QueuedError[]): never => { throw new ProcessingFailure(errors); };
    const failure = (reason: string, at: number, data?: string): QueuedError => smimeError(reason, 'CMS_verify', at, data);
    const embedded = contentOf(info);
    if (supplied === null && embedded === null) return refuse(NO_CONTENT);
    if (info.type !== CONTENT_TYPE.signed) return refuse(NOT_SIGNED, failure('no signers', 332));
    const data = signedDataFrom(info.content!);
    if (data.signers.length === 0) return refuse(failure('no signers', 332));
    const included = includedCertificates(data);
    const candidates = [...others, ...(line.has('nointern') ? [] : included)];
    const signers = data.signers.map(({ identifier }) => candidates.find((candidate) => identifies(identifier, candidate))
      ?? refuse(failure('signer certificate not found', 347)));
    const chains: (readonly X509Certificate[] | null)[] = signers.map(() => null);
    if (!line.has('noverify')) {
      const lists: readonly CertificateRevocationList[] = embeddedCredentials(info.content!).crls;
      signers.forEach((signer, index) => {
        const { accepted, error, chain } = this.validatedPath(signer, store, included, lists, settings);
        this.lastVerifyError = error;
        if (!accepted) refuse(smimeError('certificate verify error', 'cms_signerinfo_verify_cert', 289, `Verify error: ${verifyErrorText(error)}`));
        if (line.has('cades')) chains[index] = chain;
      });
    }
    if (!line.has('no_attr_verify') && !line.has('nosigs')) {
      data.signers.forEach((record, index) => {
        const errors = record.signedAttributes === null ? null : attributeSignatureErrors(record, signers[index], chains[index]);
        if (errors !== null) refuse(...errors);
      });
    }
    const content = supplied === null || line.has('binary') ? supplied ?? embedded! : canonicalContent(supplied, { asciiLines: data.contentType === ASCII_TEXT_CONTENT || line.has('asciicrlf') });
    if (!silent) this.output += bytesToFileText(this.shownContent(content));
    if (!line.has('no_content_verify') && !line.has('nosigs')) {
      data.signers.forEach((record, index) => {
        const errors = contentSignatureErrors(data, record, signers[index], content);
        if (errors !== null) refuse(...errors, failure('content verify error', 456));
      });
    }
    return { data, signers };
  }

  private signReceipt(certificateFile: string | undefined, keyFile: string | undefined): OpenSslResult {
    const others = this.certificateFile('certificate file');
    const certificate = this.certificate(certificateFile ?? '-', 'receipt signer certificate file');
    const key: PkiPrivateKey = this.signingKey(keyFile ?? certificateFile ?? '-');
    const { info } = this.message();
    const format = this.openMessageOutput('sign_receipt');
    return this.process(3, [], () => {
      if (info.type !== CONTENT_TYPE.signed) throw new ProcessingFailure([NOT_SIGNED]);
      const [original] = signedDataFrom(info.content!).signers;
      const receipt = receiptFor(original);
      if (!(receipt instanceof Uint8Array)) throw new ProcessingFailure(receipt);
      const { line } = this;
      const digestAttribute = attribute(ATTRIBUTE.signedDigest, der.octetString(signedMessageDigest(original)!));
      const data = withSigner(emptySignedData(RECEIPT_CONTENT, others), {
        certificate, key, digest: null, keyOptions: [], byKeyIdentifier: line.has('keyid'), withoutAttributes: false, withoutCapabilities: line.has('nosmimecap'),
        withoutCertificate: line.has('nocerts'), advanced: line.has('cades'), extraAttributes: [digestAttribute],
      }, { content: receipt }, { now: this.host.now(), random: this.random });
      this.write(format, encodedSignedData(data, receipt, 'cms'), messageKind(data));
    });
  }

  private verifyReceipt(settings: PathParameters): OpenSslResult {
    const { line, host } = this;
    const others = this.certificateFile('certificate file');
    const { info } = this.message();
    const path = line.value('verify_receipt')!;
    const errno = host.readErrno(path);
    const format = this.format('rctform');
    if (errno !== null) this.refuse(`Can't open receipt file ${path}`, printErrors(host, openFailed(path, format === 'DER' ? 'rb' : 'r', errno)));
    const receipt = this.received(format, fileTextToBytes(host.readFile(path) ?? ''), {}, 'Error reading receipt Content Info');
    this.openMessageOutput('verify_receipt');
    const store = this.trust();
    return this.process(4, ['Verification failure'], () => {
      const { data } = this.verified(receipt.info, null, { others, store, settings, silent: true });
      const problem = info.type === CONTENT_TYPE.signed ? receiptProblem(data, signedDataFrom(info.content!)) : NOT_SIGNED;
      if (problem !== null) throw new ProcessingFailure([problem]);
      this.say('Verification successful');
    });
  }

  private createDigest(digest: OpenSslDigest): OpenSslResult {
    const content = this.content();
    const format = this.openMessageOutput('digest_create');
    const written: EncodedContent = this.streaming() ? { pieces: writtenPieces(content) } : content;
    this.write(format, messageWrapper(CONTENT_TYPE.digested, written, messageSequence(
      written, der.integer(0n), cmsDigestAlgorithm(digest), encapsulatedContent(CONTENT_TYPE.data, written), der.octetString(digest.hash.digest(content)),
    )));
    return this.finished();
  }

  private verifyDigest(): OpenSslResult {
    const { info, content: supplied } = this.message();
    this.openMessageOutput('digest_verify');
    return this.process(4, ['Verification failure'], () => {
      const refuse = (error: QueuedError): never => { throw new ProcessingFailure([error]); };
      if (info.type !== CONTENT_TYPE.digested) return refuse(smimeError('type not digested data', 'CMS_digest_verify', 148));
      const { digest, content: embedded, value } = digestedDataFrom(info.content!);
      const content = supplied ?? embedded;
      if (content === null) return refuse(NO_CONTENT);
      if (digest === null) return refuse(cmsError('unknown digest algorithm', 'ossl_cms_DigestAlgorithm_init_bio', 'cms_lib', 426));
      this.output += bytesToFileText(this.shownContent(content));
      const own = digest.hash.digest(content);
      const failure = (reason: string, line: number): QueuedError => cmsError(reason, 'ossl_cms_DigestedData_do_final', 'cms_dd', line);
      if (own.length !== value.length) refuse(failure('messagedigest wrong length', 83));
      if (!equalBytes(own, value)) refuse(failure('verification failure', 88));
      this.say('Verification successful');
    });
  }

  private compress(): OpenSslResult {
    this.content();
    this.openMessageOutput('compress');
    return this.failed(3, ['Error creating CMS structure'], [smimeError(UNSUPPORTED_COMPRESSION, 'CMS_compress', 955)]);
  }

  private uncompress(): OpenSslResult {
    this.message();
    this.openMessageOutput('uncompress');
    return this.failed(4, [], [smimeError(UNSUPPORTED_COMPRESSION, 'CMS_uncompress', 949)]);
  }

  private encryptData(cipher: ContentCipher | null, secret: Uint8Array | null): OpenSslResult {
    const content = this.content();
    const format = this.openMessageOutput('EncryptedData_encrypt');
    return this.process(3, ['Error creating CMS structure'], () => {
      if (cipher === null) throw new ProcessingFailure([smimeError('no cipher', 'CMS_EncryptedData_encrypt_ex', 232)]);
      if (secret === null || secret.length === 0) throw new ProcessingFailure([cmsError('no key', 'CMS_EncryptedData_set1_key', 'cms_enc', 222)]);
      const refusal = this.cipherRefusal(cipher);
      if (refusal !== null) throw new ProcessingFailure(refusal);
      if (secret.length !== cipher.keyLength) {
        throw new ProcessingFailure([INVALID_CIPHER_KEY_LENGTH, cmsError('invalid key length', 'ossl_cms_EncryptedContent_init_bio', 'cms_enc', 141), CMS_FINAL_LIBRARY]);
      }
      const iv = this.random(cipher.ivLength);
      const sealed = sealedContent(cipher, secret, iv, content);
      this.write(format, encodedEncryptedData(
        { contentType: CONTENT_TYPE.data, algorithm: cipherAlgorithm(cipher, iv), ciphertext: null }, this.streaming() ? sealed.streamed : sealed.ciphertext,
      ));
    });
  }

  private decryptData(secret: Uint8Array | null): OpenSslResult {
    const { info, content } = this.message();
    this.openMessageOutput('EncryptedData_decrypt');
    return this.process(4, [], () => {
      if (info.type !== CONTENT_TYPE.encrypted) throw new ProcessingFailure([smimeError('type not encrypted data', 'CMS_EncryptedData_decrypt', 206)]);
      if (secret === null || secret.length === 0) throw new ProcessingFailure([cmsError('no key', 'CMS_EncryptedData_set1_key', 'cms_enc', 222)]);
      const body = encryptedBodyFrom(children(info.content!)[1]);
      this.writeOpened(body, secret, content ?? body.ciphertext, null);
    });
  }

  private createData(): OpenSslResult {
    const content = this.content();
    const format = this.openMessageOutput('data_create');
    this.write(format, dataMessage(this.streaming() ? { pieces: writtenPieces(content) } : content));
    return this.finished();
  }

  private copyData(): OpenSslResult {
    const { info } = this.message();
    this.openMessageOutput('data_out');
    return this.process(4, [], () => {
      if (info.type !== CONTENT_TYPE.data) throw new ProcessingFailure([smimeError('type not data', 'CMS_data', 110)]);
      this.output += bytesToFileText(this.shownContent(info.content?.content ?? new Uint8Array(0)));
    });
  }

  private printMessage(names: NamePrintingStyle | null): OpenSslResult {
    const { info } = this.message();
    const format = this.openMessageOutput('cmsout');
    if (this.line.has('print')) this.output += asn1ItemText('CMS_ContentInfo', info.node, 'CMS_ContentInfo', this.line.has('nameopt') ? names ?? COMPATIBLE_NAME : COMPATIBLE_NAME);
    else if (!this.line.has('noout')) this.write(format, info.node.raw, kindOf(info));
    return this.finished();
  }
}

function digestedDataFrom(node: DerNode): DigestedData {
  const [, algorithm, encapsulated, value] = children(node);
  const [, wrapper] = children(encapsulated);
  return { digest: digestOfAlgorithm(algorithm.raw), content: wrapper === undefined ? null : children(wrapper)[0].content, value: value.content };
}

function contentOf(info: ContentInfo): Uint8Array | null {
  if (info.content === null) return null;
  switch (info.type) {
    case CONTENT_TYPE.data: return info.content.content;
    case CONTENT_TYPE.signed: return signedDataFrom(info.content).content;
    case CONTENT_TYPE.digested: return digestedDataFrom(info.content).content;
    case CONTENT_TYPE.enveloped: case AUTHENTICATED_ENVELOPE: return envelopedDataFrom(info.content, info.type === AUTHENTICATED_ENVELOPE).ciphertext;
    case CONTENT_TYPE.encrypted: return encryptedBodyFrom(children(info.content)[1]).ciphertext;
    default: return null;
  }
}

function includedCertificatesOf(info: ContentInfo): readonly X509Certificate[] {
  if (info.type === CONTENT_TYPE.signed) return includedCertificates(signedDataFrom(info.content!));
  if (info.type !== CONTENT_TYPE.enveloped && info.type !== AUTHENTICATED_ENVELOPE) return [];
  const { originatorInfo } = envelopedDataFrom(info.content!, info.type === AUTHENTICATED_ENVELOPE);
  return originatorInfo === null ? [] : embeddedCredentials(parseDer(originatorInfo)).certificates;
}

function digestNames(data: SignedData): readonly string[] {
  return data.digestAlgorithms.map((present) => digestOfAlgorithm(present)?.name ?? 'unknown');
}

const messageKind = (data: SignedData): string => (data.contentType === RECEIPT_CONTENT ? 'signed-receipt' : 'signed-data');

function kindOf(info: ContentInfo): string | null {
  if (info.type === CONTENT_TYPE.enveloped) return 'enveloped-data';
  if (info.type === COMPRESSED_CONTENT) return 'compressed-data';
  return info.type === CONTENT_TYPE.signed ? messageKind(signedDataFrom(info.content!)) : null;
}

export function runCms(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(CMS_OPTIONS, argv, (path) => host.readErrno(path) === 'EISDIR');
  return parsed.ok === false ? parsed.result : resultOf(() => new CmsCommand(host, parsed.line).run());
}

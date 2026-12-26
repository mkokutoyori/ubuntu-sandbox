import { bytesToFileText } from '@/crypto/encoding';
import { materialToPrivateKey, materialToPublicKey, rsaDecryptPkcs1, rsaEncryptPkcs1 } from '@/crypto/rsa';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { der } from '@/network/pki/der/Asn1';
import { encodeCertificate } from '@/network/pki/der/X509Der';
import { objectShortName } from '@/network/pki/der/objectIdentifiers';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import type { PathParameters } from '@/network/pki/validation/PathValidation';
import { verifyErrorText } from '@/network/pki/validation/verificationErrors';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { resultOf } from './CommandSession';
import { cipherAlgorithm, cipherFrom, cipherIdentifier, openedContent, providerRefusal, sealedContent, type ContentCipher } from './ContentEncryption';
import { encodedEnvelopedData, envelopedDataFrom, type EnvelopedData } from './EnvelopedData';
import { MessageCommand, ProcessingFailure, type MessageFormat, type SignerFiles, type StructureKind } from './MessageCommand';
import { writtenPieces } from './MessageEncoding';
import { SMIME_OPTIONS } from './MessageOptionTables';
import { carriesDigest, DEFAULT_MESSAGE_DIGEST, keySignatureAlgorithm, signatureErrors, signedDigest } from './MessageSignature';
import { canonicalContent, withoutTextHeaders } from './MimeMessage';
import { LIBRARY, namedError } from './namedErrors';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { keyMismatchErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import type { TrustStore } from './OpenSslTrust';
import { CONTENT_TYPE, embeddedCredentials, type ContentInfo } from './Pkcs7Structure';
import {
  algorithm, ATTRIBUTE, attribute, attributesOf, attributeValue, certificateIdentifier, digestIdentifier, digestOfAlgorithm, encodedSignedData, identifies,
  includedCertificates, RSA_ENCRYPTION, signedBytes, signedDataFrom, sortedAttributes, standardCapabilities, type SignedData, type SignerRecord,
} from './SignedData';

type Operation = 'encrypt' | 'decrypt' | 'sign' | 'resign' | 'verify' | 'pk7out';

const OPERATIONS: readonly Operation[] = ['encrypt', 'decrypt', 'sign', 'resign', 'verify', 'pk7out'];
const SMIME_FILE = '../crypto/pkcs7/pk7_smime.c';
const DOIT_FILE = '../crypto/pkcs7/pk7_doit.c';
const LIB_FILE = '../crypto/pkcs7/pk7_lib.c';

const smimeError = (reason: string, routine: string, line: number, data?: string): QueuedError => namedError(LIBRARY.pkcs7, reason, routine, SMIME_FILE, line, data);
const doitError = (reason: string, routine: string, line: number): QueuedError => namedError(LIBRARY.pkcs7, reason, routine, DOIT_FILE, line);
const libError = (reason: string, routine: string, line: number): QueuedError => namedError(LIBRARY.pkcs7, reason, routine, LIB_FILE, line);

const DATASIGN = smimeError('pkcs7 datasign', 'PKCS7_final', 89);
const DATA_INIT = smimeError('malloc failure', 'PKCS7_final', 80);
const DECRYPT_ERROR = smimeError('decrypt error', 'PKCS7_decrypt', 516);
const PARAMETER_ERROR = namedError(LIBRARY.evp, 'cipher parameter error', 'evp_cipher_param_to_asn1_ex', '../crypto/evp/evp_lib.c', 165);
const NOT_ASYMMETRIC_CIPHER = namedError(LIBRARY.evp, 'operation not supported for this keytype', 'evp_pkey_asym_cipher_init', '../crypto/evp/asymcipher.c', 189);

const EMPTY: SignedData = {
  version: 1, digestAlgorithms: [], contentType: CONTENT_TYPE.data, content: null, certificates: [], lists: null, signers: [],
};

interface Signer { readonly certificate: X509Certificate; readonly key: PkiPrivateKey; readonly digest: OpenSslDigest; readonly signatureAlgorithm: Uint8Array }

class SmimeCommand extends MessageCommand {
  protected readonly structureKind: StructureKind = { item: 'PKCS7', label: 'PKCS7', pemLabels: ['PKCS7', 'PKCS #7 SIGNED DATA'] };

  constructor(host: OpenSslHost, line: CommandLine) {
    super(host, line);
    this.exitStatus = 0;
  }

  run(): OpenSslResult {
    const { line } = this;
    const operation = line.lastOf(OPERATIONS) as Operation | undefined;
    const signing = operation === 'sign' || operation === 'resign';
    const misplacedKey = (): never => this.usage('smime: Must have -signer before -inkey');
    const { signers, pending } = this.signerFiles(misplacedKey);
    const settings = this.pathSettings((message) => this.usage(message));
    const digest = this.digestOption();
    const cipher = this.cipherOption(line.unknown);
    if (!signing && signers.length > 0) this.usage('Multiple signers or keys not allowed');
    if (operation === undefined) this.usage('No operation (-encrypt|-sign|...) specified');
    const files = signing ? this.completeSigners(misplacedKey) : [];
    if (operation === 'decrypt' && !line.has('recip') && pending.key === undefined) this.usage('No recipient certificate or key specified');
    if (operation === 'encrypt' && line.rest.length === 0) this.usage('No recipient(s) certificate(s) specified');
    this.readPassPhrase();
    this.exitStatus = 2;
    switch (operation) {
      case 'encrypt': return this.encrypt(cipher ?? this.cipherOption('des-ede3-cbc')!);
      case 'decrypt': return this.decrypt(pending.key);
      case 'sign': return this.sign(files, digest);
      case 'resign': return this.resign(files, digest);
      case 'verify': return this.verify(settings, pending.certificate);
      case 'pk7out': return this.printStructure();
    }
  }

  protected checkStructure(info: ContentInfo): void {
    if (info.type === CONTENT_TYPE.signed) signedDataFrom(info.content!);
    else if (info.type === CONTENT_TYPE.enveloped) envelopedDataFrom(info.content!, false);
  }

  private treatment(): { readonly binary: boolean; readonly text: boolean } {
    return { binary: this.line.has('binary'), text: this.line.has('text') };
  }

  private receivedMessage(): { readonly info: ContentInfo; readonly content: Uint8Array | null } {
    const format = this.format('inform');
    const { info, content } = this.received(format, this.input(format === 'DER' ? 'binary' : 'text'), {}, 'Error reading S/MIME message');
    return { info, content: this.contentFile() ?? content };
  }

  private process(status: number, failure: string, work: () => void): OpenSslResult {
    try {
      work();
      return this.finished();
    } catch (error) {
      if (error instanceof ProcessingFailure) return this.failed(status, failure === '' ? [] : [failure], error.errors);
      throw error;
    }
  }

  private printStructure(): OpenSslResult {
    const { info } = this.receivedMessage();
    this.openOutput('text');
    this.output = this.writtenStructure('PEM', info.node.raw);
    return this.finished();
  }

  private encrypt(cipher: ContentCipher): OpenSslResult {
    const recipients = this.line.rest.map((path) => this.certificate(path, 'recipient certificate file'));
    this.certificateFile('certificates');
    const content = this.input(this.line.has('binary') ? 'binary' : 'text');
    const format = this.format('outform');
    this.openOutput(format === 'DER' ? 'binary' : 'text');
    return this.process(3, 'Error creating PKCS#7 structure', () => {
      if (cipherIdentifier(cipher) === null) {
        throw new ProcessingFailure([libError('cipher has no object identifier', 'PKCS7_set_cipher', 694), smimeError('error setting cipher', 'PKCS7_encrypt_ex', 460)]);
      }
      const streamed = this.line.lastOf(['stream', 'indef', 'noindef']);
      const refusal = cipher.authenticated ? PARAMETER_ERROR : providerRefusal(cipher, this.line.values('provider').includes('legacy'));
      if (recipients.some(({ publicKey }) => publicKey.algorithm !== 'rsa')) {
        throw new ProcessingFailure([
          libError('encryption not supported for this key type', 'PKCS7_RECIP_INFO_set', 645), smimeError('error adding recipient', 'PKCS7_encrypt_ex', 467),
        ]);
      }
      if (refusal !== null) throw new ProcessingFailure([refusal, DATA_INIT]);
      const random = (length: number): Uint8Array => this.host.randomBytes(length);
      const [key, iv] = [random(cipher.keyLength), random(cipher.ivLength)];
      const sealed = sealedContent(cipher, key, iv, canonicalContent(content, this.treatment()));
      const data: EnvelopedData = {
        version: 0, originatorInfo: null, attributes: null, tag: null, contentType: CONTENT_TYPE.data, algorithm: cipherAlgorithm(cipher, iv), ciphertext: null,
        recipients: recipients.map((certificate) => ({
          kind: 'transport', version: 0, identifier: certificateIdentifier(certificate), algorithm: algorithm(RSA_ENCRYPTION, der.null()),
          encryptedKey: rsaEncryptPkcs1(materialToPublicKey(certificate.publicKey.material)!, key, random),
        })),
      };
      const structure = encodedEnvelopedData(data, streamed === undefined || streamed === 'noindef' ? sealed.ciphertext : sealed.streamed);
      this.write(format, structure, 'enveloped-data');
    });
  }

  private write(
    format: MessageFormat, structure: Uint8Array, kind: string | null, detached: { readonly content: Uint8Array; readonly digests: readonly string[] } | null = null,
  ): void {
    const style = this.style('application/x-pkcs7-');
    this.output += this.mailHeaders(style)
      + (format === 'SMIME' ? this.writtenMessage(style, structure, kind, detached) : this.writtenStructure(format, structure));
  }

  private decrypt(keyFile: string | undefined): OpenSslResult {
    const { line } = this;
    const certificate = line.has('recip') ? this.certificate(line.value('recip')!, 'recipient certificate file') : null;
    const key = this.signingKey(keyFile ?? line.value('recip')!);
    const { info } = this.receivedMessage();
    this.openOutput(line.has('binary') ? 'binary' : 'text');
    return this.process(4, 'Error decrypting PKCS#7 structure', () => {
      if (info.type !== CONTENT_TYPE.enveloped) throw new ProcessingFailure([smimeError('wrong content type', 'PKCS7_decrypt', 505)]);
      const mismatch = certificate !== null && publicKeyOf(key).material !== certificate.publicKey.material;
      if (mismatch) {
        throw new ProcessingFailure([...keyMismatchErrors(key, certificate.publicKey), smimeError('private key does not match certificate', 'PKCS7_decrypt', 511)]);
      }
      const { data, errors } = this.openedEnvelope(envelopedDataFrom(info.content!, false), key, certificate);
      if (line.has('text')) this.output += bytesToFileText(this.textOf(data, []));
      else this.output += bytesToFileText(data);
      if (errors !== null) throw new ProcessingFailure(errors);
    });
  }

  private textOf(content: Uint8Array, after: readonly QueuedError[]): Uint8Array {
    const text = withoutTextHeaders(content);
    if ('errors' in text) throw new ProcessingFailure([...text.errors, ...after]);
    return text.value;
  }

  private openedEnvelope(data: EnvelopedData, key: PkiPrivateKey, certificate: X509Certificate | null): ReturnType<typeof openedContent> {
    const refuse = (error: QueuedError): never => { throw new ProcessingFailure([error, DECRYPT_ERROR]); };
    const read = cipherFrom(data.algorithm);
    if (read === null) return refuse(doitError('unsupported cipher type', 'PKCS7_dataDecode', 484));
    if (data.ciphertext === null) return refuse(doitError('no content', 'PKCS7_dataDecode', 496));
    const transported = data.recipients.flatMap((recipient) => (recipient.kind === 'transport' ? [recipient] : []));
    const matching = certificate === null ? transported : transported.filter(({ identifier }) => identifies(identifier, certificate)).slice(0, 1);
    if (certificate !== null && matching.length === 0) return refuse(doitError('no recipient matches certificate', 'PKCS7_dataDecode', 560));
    const rsa = materialToPrivateKey(key.material);
    if (rsa === null) return refuse(NOT_ASYMMETRIC_CIPHER);
    const { chosen, iv } = read;
    const wanted = certificate === null ? read.nominalKeyLength : chosen.keyLength;
    const keys = matching.map(({ encryptedKey }) => rsaDecryptPkcs1(rsa, encryptedKey)).filter((opened) => opened !== null && opened.length === wanted);
    return openedContent(chosen, keys.at(-1) ?? this.host.randomBytes(chosen.keyLength), iv ?? new Uint8Array(chosen.ivLength), data.ciphertext, new Uint8Array(0));
  }

  private signer({ certificate: certificatePath, key: keyPath }: SignerFiles, chosen: OpenSslDigest | null): Signer {
    this.exitStatus = 3;
    const certificate = this.certificate(certificatePath, 'signer certificate');
    const key = this.signingKey(keyPath);
    if (publicKeyOf(key).material !== certificate.publicKey.material) {
      throw new ProcessingFailure([
        ...keyMismatchErrors(certificate.publicKey, key), smimeError('private key does not match certificate', 'PKCS7_sign_add_signer', 125),
      ]);
    }
    const digest = chosen ?? findDigest(DEFAULT_MESSAGE_DIGEST)!;
    const signatureAlgorithm = keySignatureAlgorithm(key, digest);
    if (signatureAlgorithm === null) throw new ProcessingFailure([smimeError('pkcs7 add signature error', 'PKCS7_sign_add_signer', 130)]);
    return { certificate, key, digest, signatureAlgorithm };
  }

  private signedWith({ certificate, key, digest, signatureAlgorithm }: Signer, messageDigest: Uint8Array, content: Uint8Array | null): SignerRecord {
    const { line, host } = this;
    const bare: SignerRecord = {
      version: 1, identifier: certificateIdentifier(certificate), digestAlgorithm: algorithm(digestIdentifier(digest), der.null()), signedAttributes: null,
      signatureAlgorithm, signature: new Uint8Array(0), unsignedAttributes: null,
    };
    if (line.has('noattr') && content === null) return bare;
    const signedAttributes = line.has('noattr') ? null : sortedAttributes([
      attribute(ATTRIBUTE.contentType, der.oid(CONTENT_TYPE.data)), ...(content === null ? [] : [attribute(ATTRIBUTE.signingTime, der.time(host.now()))]),
      attribute(ATTRIBUTE.messageDigest, der.octetString(messageDigest)), ...(line.has('nosmimecap') ? [] : [attribute(ATTRIBUTE.capabilities, standardCapabilities())]),
    ]);
    const label = signedAttributes === null ? digest.label : objectShortName(digestIdentifier(digest));
    const signed = signedDigest(key, digest, signedAttributes === null ? content! : signedBytes(signedAttributes), label, (length) => host.randomBytes(length));
    if (signed.ok === false) {
      throw new ProcessingFailure([...signed.errors, ...(signedAttributes === null ? [doitError('EVP lib', 'PKCS7_dataFinal', 849)] : []), DATASIGN]);
    }
    return { ...bare, signedAttributes, signature: signed.signature };
  }

  private withSigner(data: SignedData, signer: Signer, record: SignerRecord): SignedData {
    const known = data.digestAlgorithms.some((present) => digestOfAlgorithm(present)?.name === signer.digest.name);
    return {
      ...data, digestAlgorithms: known ? data.digestAlgorithms : [...data.digestAlgorithms, record.digestAlgorithm],
      certificates: this.line.has('nocerts') ? data.certificates : [...data.certificates, encodeCertificate(signer.certificate)],
      signers: [...data.signers, record],
    };
  }

  private sign(files: readonly SignerFiles[], digest: OpenSslDigest | null): OpenSslResult {
    const { line } = this;
    const others = this.certificateFile('certificates');
    const input = this.input(line.has('binary') ? 'binary' : 'text');
    const format = this.format('outform');
    this.openOutput(format === 'DER' ? 'binary' : 'text');
    return this.process(3, '', () => {
      const detached = !line.has('nodetach');
      const signers = files.map((names) => this.signer(names, digest));
      const content = canonicalContent(input, this.treatment());
      let data: SignedData = { ...EMPTY, certificates: others.map(encodeCertificate) };
      for (const signer of signers) data = this.withSigner(data, signer, this.signedWith(signer, signer.digest.hash.digest(content), content));
      const streamed = !detached && (line.lastOf(['stream', 'indef', 'noindef']) ?? 'noindef') !== 'noindef';
      const structure = encodedSignedData(data, detached ? null : streamed ? { pieces: writtenPieces(content) } : content, 'pkcs7');
      this.write(format, structure, 'signed-data', detached ? { content, digests: digestNames(data) } : null);
    });
  }

  private resign(files: readonly SignerFiles[], digest: OpenSslDigest | null): OpenSslResult {
    this.certificateFile('certificates');
    const { info, content } = this.receivedMessage();
    const format = this.format('outform');
    this.openOutput(format === 'DER' ? 'binary' : 'text');
    return this.process(3, '', () => {
      let data = info.type === CONTENT_TYPE.signed ? signedDataFrom(info.content!) : EMPTY;
      for (const names of files) {
        const signer = this.signer(names, digest);
        const twin = data.signers.find((present) => present.signedAttributes !== null && digestOfAlgorithm(present.digestAlgorithm)?.name === signer.digest.name);
        const value = twin === undefined ? null : attributeValue(twin.signedAttributes, ATTRIBUTE.messageDigest);
        if (value === null && !this.line.has('noattr')) {
          throw new ProcessingFailure([smimeError('no matching digest type found', 'pkcs7_copy_existing_digest', 208)]);
        }
        data = this.withSigner(data, signer, this.signedWith(signer, value?.content ?? new Uint8Array(0), null));
      }
      const structure = encodedSignedData(data, data.content, 'pkcs7');
      const detached = !this.line.has('nodetach') && content !== null ? { content: canonicalContent(content, this.treatment()), digests: digestNames(data) } : null;
      this.write(format, structure, 'signed-data', detached);
    });
  }

  private verify(settings: PathParameters, signerOutput: string | undefined): OpenSslResult {
    const { line } = this;
    const others = this.certificateFile('certificates');
    const { info, content } = this.receivedMessage();
    this.openOutput(line.has('binary') ? 'binary' : 'text');
    const store = this.trust();
    try {
      const signers = this.verified(info, content, others, store, settings);
      this.say('Verification successful');
      if (signerOutput === undefined) return this.finished();
      const errors = this.writeCertificates(signerOutput, signers);
      return errors === null ? this.finished() : this.failed(5, [`Error writing signers to ${signerOutput}`], errors);
    } catch (error) {
      if (error instanceof ProcessingFailure) return this.failed(4, ['Verification failure'], error.errors);
      throw error;
    }
  }

  private verified(
    info: ContentInfo, supplied: Uint8Array | null, others: readonly X509Certificate[], store: TrustStore, settings: PathParameters,
  ): readonly X509Certificate[] {
    const { line } = this;
    const refuse = (...errors: readonly QueuedError[]): never => { throw new ProcessingFailure(errors); };
    if (info.type !== CONTENT_TYPE.signed) return refuse(smimeError('wrong content type', 'PKCS7_verify', 232));
    const data = signedDataFrom(info.content!);
    const content = supplied ?? data.content;
    if (content === null) return refuse(smimeError('no content', 'PKCS7_verify', 238));
    if (data.signers.length === 0) return refuse(smimeError('no signatures on data', 'PKCS7_verify', 259));
    const included = includedCertificates(data);
    const signers = data.signers.map(({ identifier }) => [...others, ...(line.has('nointern') ? [] : included)].find((candidate) => identifies(identifier, candidate))
      ?? refuse(smimeError('signer certificate not found', 'PKCS7_get0_signers', 428)));
    if (!line.has('noverify')) {
      const lists: readonly CertificateRevocationList[] = embeddedCredentials(info.content!).crls;
      for (const signer of signers) {
        const { accepted, error } = this.validatedPath(signer, store, line.has('nochain') ? [] : included, lists, settings);
        if (!accepted) return refuse(smimeError('certificate verify error', 'PKCS7_verify', 293, `Verify error: ${verifyErrorText(error)}`));
      }
    }
    if (data.digestAlgorithms.some((present) => digestOfAlgorithm(present) === null)) return refuse(doitError('unknown digest type', 'pkcs7_bio_add_digest', 82));
    this.output += bytesToFileText(line.has('text') ? this.textOf(content, [smimeError('smime text error', 'PKCS7_verify', 347)]) : content);
    if (line.has('nosigs')) return signers;
    data.signers.forEach((record, index) => {
      const errors = this.recordErrors(data, record, signers[index], content);
      if (errors !== null) refuse(...errors, smimeError('signature failure', 'PKCS7_verify', 361));
    });
    return signers;
  }

  private recordErrors(data: SignedData, record: SignerRecord, signer: X509Certificate, content: Uint8Array): readonly QueuedError[] | null {
    const verifyError = (reason: string, line: number): QueuedError => doitError(reason, 'PKCS7_signatureVerify', line);
    const digest = digestOfAlgorithm(record.digestAlgorithm);
    const listed = digest !== null && data.digestAlgorithms.some((present) => digestOfAlgorithm(present)?.name === digest.name);
    if (!listed) return [verifyError('unable to find message digest', 1039)];
    const attributes = attributesOf(record.signedAttributes);
    if (attributes.length > 0) {
      const outcome = carriesDigest(attributeValue(record.signedAttributes, ATTRIBUTE.messageDigest), digest, content);
      if (outcome === 'missing') return [verifyError('unable to find message digest', 1076)];
      if (outcome !== 'same') return [verifyError('digest failure', 1081)];
    }
    const errors = signatureErrors(signer.publicKey, digest, attributes.length > 0 ? signedBytes(record.signedAttributes!) : content, record.signature);
    return errors === null ? null : [...errors, verifyError('signature failure', 1122)];
  }
}

function digestNames(data: SignedData): readonly string[] {
  return data.digestAlgorithms.map((present) => digestOfAlgorithm(present)?.name ?? 'unknown');
}

export function runSmime(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(SMIME_OPTIONS, argv, (path) => host.readErrno(path) === 'EISDIR');
  return parsed.ok === false ? { ...parsed.result, exitCode: 0 } : resultOf(() => new SmimeCommand(host, parsed.line).run());
}

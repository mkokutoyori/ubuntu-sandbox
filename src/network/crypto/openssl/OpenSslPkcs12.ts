import { canonicalCipherName } from '@/crypto/cipher/namedCiphers';
import { bytesToBinaryString, bytesToFileText, bytesToHex, fileTextToBytes, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import type { HashAlgorithm } from '@/crypto/hash';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { certToPem } from '@/network/pki/pem';
import { children, DerError, integerValue, oidValue, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { objectByText, objectLongName, objectShortName } from '@/network/pki/der/objectIdentifiers';
import {
  isPasswordScheme, legacyAlgorithmOf, OID_PBES2, OID_PBKDF2, OID_SCRYPT,
} from '@/network/pki/der/PasswordEncryption';
import {
  bmpText, buildPkcs12, certificateOfBag, keyInfoOfBag, nestedPkcs12Bags, parsePkcs12, pkcs12Bags, PKCS12_BAG, OID_LOCAL_KEY_ID, verifiesPkcs12Mac,
  type Pkcs12Attribute, type Pkcs12Bag, type Pkcs12CertificateEntry, type Pkcs12File, type Pkcs12KeyEntry, type Pkcs12Protection,
} from '@/network/pki/der/Pkcs12Der';
import { certificateThumbprint } from '@/network/pki/thumbprint';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { x509VerifyError } from '@/network/pki/x509VerifyErrors';
import { asn1LibraryError } from './Asn1Dump';
import { PKCS12_OPTIONS } from './ContainerOptionTables';
import { findDigest } from './OpenSslDigests';
import { BAD_DECRYPT, fetchUnsupported, PEM_PASS_PHRASE_UNREADABLE, PKCS12_CIPHERFINAL, printErrors, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { outputRefusal, readInputText, type OutputTarget } from './OpenSslIo';
import {
  certificateNameText, loadCertificates, loadPrivateKey, passPhraseFailure, passPhraseSource, writtenPrivateKey,
} from './OpenSslKeys';
import { parseCommandLine, parseLong, type CommandLine } from './OpenSslOptions';
import { Transcript } from './OpenSslTranscript';
import { anchorsFrom } from './OpenSslTrust';

const LEGACY_CERTIFICATE_SCHEME = 'PBE-SHA1-RC2-40';
const TRIPLE_DES_SCHEME = 'PBE-SHA1-3DES';
const DEFAULT_CIPHER = 'aes-256-cbc';
const KEY_EXCHANGE = 0x10;
const KEY_SIGNATURE = 0x80;

const pkcs12Error = (code: number, routine: string, reason: string, file: string, line: number, data?: string): QueuedError => ({
  code: 0x11800000 + code, library: 'PKCS12 routines', routine, reason, file: `../crypto/pkcs12/${file}`, line, ...(data === undefined ? {} : { data }),
});

const NOTHING_TO_EXPORT = 'Nothing to export due to -noout or -nocerts and -nokeys';

interface Settings {
  readonly line: CommandLine;
  readonly legacy: boolean;
  readonly cipher: string | null;
  readonly inputPassword: string | null;
  readonly outputPassword: string | null;
  readonly target: OutputTarget;
}

const EXPORT_IGNORES: readonly string[] = ['info', 'nomacver', 'clcerts', 'cacerts'];

const IMPORT_IGNORES: readonly (readonly [readonly string[], string])[] = [
  [['inkey'], 'inkey'], [['certfile'], 'certfile'], [['passcerts'], 'passcerts'], [['chain'], 'chain'], [['untrusted'], 'untrusted'],
  [['CAfile'], 'CAfile'], [['CApath'], 'CApath'], [['CAstore'], 'CAstore'], [['no-CAfile'], 'no-CAfile'], [['no-CApath'], 'no-CApath'],
  [['no-CAstore'], 'no-CAstore'], [['name'], 'name'], [['caname'], 'caname'], [['CSP'], 'CSP'], [['LMK'], 'LMK'],
];

function ignoredOptions(line: CommandLine, exporting: boolean, encryptionFlag: string | null): string[] {
  if (exporting) {
    return [
      ...EXPORT_IGNORES.filter((name) => line.has(name)).map((name) => `Warning: -${name} option ignored with -export`),
      ...(encryptionFlag === null ? [] : [`Warning: output encryption option -${encryptionFlag} ignored with -export`]),
    ];
  }
  const nomac = line.has('nomac');
  const usage = line.lastOf(['keyex', 'keysig']);
  const ignored = [
    ...IMPORT_IGNORES.filter(([names]) => names.some((name) => line.has(name))).map(([, shown]) => shown),
    ...(usage === undefined ? [] : [usage]), ...(line.has('keypbe') ? ['keypbe'] : []),
    ...(!nomac && (line.has('certpbe') || line.has('descert')) ? ['certpbe and -descert'] : []),
    ...(line.has('macalg') ? ['macalg'] : []), ...(line.has('iter') || line.has('noiter') ? ['iter and -noiter'] : []),
    ...(line.has('nomaciter') && !nomac ? ['nomaciter'] : []), ...(nomac ? ['nomac'] : []),
  ];
  return ignored.map((name) => `Warning: -${name} option ignored without -export`);
}

export function runPkcs12(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKCS12_OPTIONS, argv, (path) => host.readErrno(path) === 'EISDIR');
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  for (const [option, value] of line.inOrder()) {
    if ((option === 'certpbe' || option === 'keypbe') && value !== 'NONE' && objectByText(value) === undefined) return line.usageError(`Unknown PBE algorithm ${value}`);
  }
  if (line.rest.length > 0) return line.usageError();
  const named = line.unknown === null ? undefined : canonicalCipherName(line.unknown);
  if (line.unknown !== null && named === undefined) return line.usageError(`pkcs12: Unknown cipher: ${line.unknown}`);
  const plainFlag = line.lastOf(['noenc', 'nodes']);
  const exporting = line.has('export');
  const transcript = new Transcript();
  const legacy = line.has('legacy');
  ignoredOptions(line, exporting, line.unknown ?? plainFlag ?? null).forEach((warning) => transcript.say(warning));

  const refuse = (message: string): OpenSslResult => { transcript.say(message); return transcript.result(host, { path: undefined, mode: 'text' }, 1); };
  const certificatePassword = passPhraseSource(host, line.value('passcerts'));
  if (certificatePassword.ok === false) {
    return refuse(passPhraseFailure(host, line.value('passcerts')!, 'Error getting certificate file password', certificatePassword.error));
  }
  const inArgument = (exporting ? undefined : line.value('password')) ?? line.value('passin');
  const outArgument = (exporting ? line.value('password') : undefined) ?? line.value('passout');
  const input = passPhraseSource(host, inArgument);
  if (input.ok === false) return refuse(passPhraseFailure(host, inArgument!, 'Error getting passwords', input.error));
  const output = passPhraseSource(host, outArgument);
  if (output.ok === false) return refuse(passPhraseFailure(host, outArgument!, 'Error getting passwords', output.error));
  const given = exporting ? output.value : input.value;
  if (line.has('twopass')) {
    return refuse(given === null
      ? "Enter MAC Password:\nCan't read Password"
      : `Option -twopass cannot be used with ${exporting ? '-passout' : '-passin'} or -password`);
  }
  const settings: Settings = {
    line, legacy, inputPassword: input.value, outputPassword: output.value,
    cipher: named ?? (plainFlag === undefined ? (legacy ? 'des-ede3-cbc' : DEFAULT_CIPHER) : null),
    target: { path: line.value('out'), mode: exporting ? 'binary' : 'text', ownerOnly: 'pkcs12' },
  };
  return exporting ? exported(host, settings, transcript) : imported(host, settings, transcript);
}

interface ExportMaterial { readonly key: PkiPrivateKey | null; readonly own: X509Certificate | null; readonly others: readonly X509Certificate[] }

function exportMaterial(host: OpenSslHost, { line, inputPassword }: Settings, say: (text: string) => void): ExportMaterial | { readonly failure: string } {
  const source = line.value('in');
  let key: PkiPrivateKey | null = null;
  if (!line.has('nokeys') && !line.has('noout')) {
    const keyFile = line.value('inkey');
    const read = loadPrivateKey(host, keyFile ?? source, inputPassword, keyFile === undefined ? 'private key from -in file' : 'private key from -inkey file');
    if (read.ok === false) return { failure: read.error };
    key = read.value;
  }
  let own: X509Certificate | null = null;
  const others: X509Certificate[] = [];
  if (!line.has('nocerts') && !line.has('noout')) {
    const read = loadCertificates(host, source, 'certificates from -in file');
    if (read.ok === false) return { failure: read.error };
    others.push(...read.value);
    if (key !== null) {
      const holder = key;
      const index = others.findIndex((certificate) => privateKeyPairsWith(certificate.publicKey, holder));
      if (index < 0) {
        return {
          failure: withErrors(host, `No cert in -in file '${source ?? '(null)'}' matches private key`, others.flatMap((certificate) => (
            certificate.publicKey.algorithm === holder.algorithm ? [KEY_VALUES_MISMATCH] : [DIFFERENT_KEY_TYPES, KEY_TYPE_MISMATCH]))),
        };
      }
      [own] = others.splice(index, 1);
    }
  } else say('Warning: -chain option ignored with -nocerts');

  const untrusted: X509Certificate[] = [];
  if (line.value('untrusted') !== undefined) {
    const read = loadCertificates(host, line.value('untrusted'), 'untrusted certificates');
    if (read.ok === false) return { failure: read.error };
    untrusted.push(...read.value);
  }
  if (line.has('chain') && !line.has('nocerts')) {
    const issuers = issuersOf(host, line, own ?? others[0], untrusted);
    if ('failure' in issuers) return issuers;
    for (const issuer of issuers.chain) if (!others.some((known) => sameCertificate(known, issuer))) others.push(issuer);
  }
  if (line.value('certfile') !== undefined) {
    const read = loadCertificates(host, line.value('certfile'), 'extra certificates from -certfile');
    if (read.ok === false) return { failure: read.error };
    others.push(...read.value);
  }
  return { key, own, others };
}

const x509Error = (code: number, reason: string, line: number): QueuedError => ({
  code: 0x05800000 + code, library: 'x509 certificate routines', routine: 'X509_check_private_key', reason, file: '../crypto/x509/x509_cmp.c', line,
});
const KEY_VALUES_MISMATCH = x509Error(0x74, 'key values mismatch', 405);
const KEY_TYPE_MISMATCH = x509Error(0x73, 'key type mismatch', 408);

const DIFFERENT_KEY_TYPES: QueuedError = {
  code: 0x03000065, library: 'digital envelope routines', routine: 'evp_keymgmt_util_match', reason: 'different key types',
  file: '../crypto/evp/keymgmt_lib.c', line: 370,
};

const sameCertificate = (left: X509Certificate, right: X509Certificate): boolean => certificateThumbprint(left) === certificateThumbprint(right);

function issuersOf(
  host: OpenSslHost, line: CommandLine, certificate: X509Certificate | undefined, untrusted: readonly X509Certificate[],
): { readonly chain: readonly X509Certificate[] } | { readonly failure: string } {
  if (certificate === undefined) return { failure: 'No end entity certificate to check with -chain' };
  const anchors = anchorsFrom(host, line);
  if (anchors.ok === false) return { failure: anchors.error };
  const diagnosis = new CertificateVerifier({ trustAnchors: anchors.value, clock: () => host.now(), crls: [], revocationCheck: 'none', securityLevel: 0 })
    .diagnose(certificate, undefined, untrusted);
  if (diagnosis.reason === null) return { chain: diagnosis.chain.slice(1) };
  const culprit = diagnosis.chain[diagnosis.depth] ?? certificate;
  return { failure: `Error getting chain: ${x509VerifyError(diagnosis.reason, culprit, [], diagnosis.chain).texte}` };
}

function schemeOf(line: CommandLine, option: 'certpbe' | 'keypbe', legacyScheme: string, legacy: boolean): string | null | undefined {
  const chosen = option === 'certpbe' ? line.lastOf(['certpbe', 'descert', 'nomac']) : line.lastOf(['keypbe']);
  if (chosen === 'nomac' || (chosen === option && line.value(option) === 'NONE')) return null;
  if (chosen === 'descert') return TRIPLE_DES_SCHEME;
  return chosen === undefined ? (legacy ? legacyScheme : undefined) : line.value(option);
}

const ENCRYPT_FAILURES: Readonly<Record<'certpbe' | 'keypbe', readonly QueuedError[]>> = {
  certpbe: [
    pkcs12Error(103, 'PKCS12_item_i2d_encrypt_ex', 'encrypt error', 'p12_decr.c', 186),
    pkcs12Error(103, 'PKCS12_pack_p7encdata_ex', 'encrypt error', 'p12_add.c', 133),
  ],
  keypbe: [
    pkcs12Error(103, 'PKCS12_item_i2d_encrypt_ex', 'encrypt error', 'p12_decr.c', 186),
    pkcs12Error(103, 'PKCS8_set0_pbe_ex', 'encrypt error', 'p12_p8e.c', 80),
  ],
};

function schemeRefusal(scheme: string | null | undefined, option: 'certpbe' | 'keypbe', legacy: boolean): readonly QueuedError[] | null {
  if (scheme === null || scheme === undefined) return null;
  if (!isPasswordScheme(scheme)) {
    return [{
      code: 0x03000079, library: 'digital envelope routines', routine: 'EVP_PBE_CipherInit_ex', reason: 'unknown pbe algorithm',
      file: '../crypto/evp/evp_pbe.c', line: 109, data: `TYPE=${scheme}`,
    }, ...ENCRYPT_FAILURES[option]];
  }
  const needed = legacyAlgorithmOf(objectByText(scheme)?.oid ?? '');
  return needed === null || legacy ? null : [fetchUnsupported(needed.algorithm, needed.properties), ...ENCRYPT_FAILURES[option]];
}

function iterationsOf(line: CommandLine): { readonly encryption: number | undefined; readonly mac: number | undefined } {
  let encryption: number | undefined;
  let mac: number | undefined;
  for (const [option, value] of line.inOrder()) {
    if (option === 'iter') { encryption = parseLong(value) ?? undefined; mac = encryption; }
    else if (option === 'noiter') encryption = 1;
    else if (option === 'nomaciter') mac = 1;
  }
  return { encryption, mac };
}

function exported(host: OpenSslHost, settings: Settings, transcript: Transcript): OpenSslResult {
  const { line, legacy, outputPassword, cipher, target } = settings;
  const refuse = (message: string): OpenSslResult => { transcript.say(message); return transcript.result(host, { path: undefined, mode: 'text' }, 1); };
  const without = (name: string): boolean => line.has(name) || line.has('noout');
  if (without('nocerts') && without('nokeys')) return refuse(NOTHING_TO_EXPORT);
  const material = exportMaterial(host, settings, (text) => transcript.say(text));
  if ('failure' in material) return refuse(material.failure);
  const { key, own, others } = material;
  const needsPassword = !(cipher === null && line.has('nomac'));
  if (outputPassword === null && needsPassword) return refuse(withErrors(host, "Enter Export Password:\nCan't read Password", [PROMPT_FAILURE]));
  const password = outputPassword ?? '';

  const aliases = line.values('caname');
  const name = line.value('name');
  const localKeyId = key !== null && own !== null ? hexToBytes(certificateThumbprint(own)) : undefined;
  const identity = { ...(name === undefined ? {} : { friendlyName: name }), ...(localKeyId === undefined ? {} : { localKeyId }) };
  const certificates: Pkcs12CertificateEntry[] = [
    ...(own === null ? [] : [{ certificate: own, ...identity }]),
    ...others.map((certificate, index) => ({ certificate, ...(aliases[index] === undefined ? {} : { friendlyName: aliases[index] }) })),
  ];
  const usage = line.lastOf(['keyex', 'keysig']);
  const cspName = line.value('CSP');
  const keyEntry: Pkcs12KeyEntry | null = key === null ? null : {
    key, ...identity, ...(cspName === undefined ? {} : { cspName }), ...(line.has('LMK') ? { localMachineKeySet: true } : {}),
    ...(usage === undefined ? {} : { keyUsage: usage === 'keyex' ? KEY_EXCHANGE : KEY_SIGNATURE }),
  };
  const certificateScheme = schemeOf(line, 'certpbe', LEGACY_CERTIFICATE_SCHEME, legacy);
  const keyScheme = schemeOf(line, 'keypbe', TRIPLE_DES_SCHEME, legacy);
  const refusal = (certificates.length > 0 ? schemeRefusal(certificateScheme, 'certpbe', legacy) : null)
    ?? (keyEntry === null ? null : schemeRefusal(keyScheme, 'keypbe', legacy));
  if (refusal !== null) return refuse(withErrors(host, `Error creating PKCS12 structure for ${target.path ?? '(null)'}`, refusal));

  const digestName = line.value('macalg') ?? (legacy ? 'sha1' : 'sha256');
  const digest = findDigest(digestName);
  const digestObject = digest === null ? undefined : objectByText(digest.name);
  if (digest === null || digestObject === undefined) return line.usageError(`pkcs12: Unknown option or message digest: ${digestName}`);
  const iterations = iterationsOf(line);
  const protection: Pkcs12Protection = {
    ...(certificateScheme === undefined ? {} : { certificateScheme }), ...(keyScheme === undefined ? {} : { keyScheme }),
    ...(iterations.encryption === undefined ? {} : { iterations: iterations.encryption }),
    mac: line.has('nomac') ? null : { digest: { oid: digestObject.oid, hash: digest.hash }, iterations: iterations.mac ?? 2048 },
  };
  const encoded = buildPkcs12(certificates, keyEntry, password, (length) => host.randomBytes(length), protection);
  const blocked = outputRefusal(host, target);
  if (blocked !== null) return refuse(blocked);
  transcript.print(bytesToFileText(encoded));
  return transcript.result(host, target);
}

const PROMPT_FAILURE: QueuedError = {
  code: 0x1400006b, library: 'UI routines', routine: 'UI_process', reason: 'processing error', file: '../crypto/ui/ui_lib.c', line: 544, data: 'while reading strings',
};

const NOT_A_PKCS12: readonly QueuedError[] = [
  asn1LibraryError(168, 'asn1_check_tlen', 'wrong tag', 'tasn_dec.c', 1156),
  asn1LibraryError(0x8010a, 'asn1_item_embed_d2i', 'nested asn1 error', 'tasn_dec.c', 322, 'Type=PKCS12'),
];

function hashByIdentifier(oid: string): HashAlgorithm | null {
  return findDigest(objectLongName(oid))?.hash ?? null;
}

type MacVerdict = { readonly password: string | null; readonly notice?: string } | null;

function authenticated(file: Pkcs12File, password: string): MacVerdict {
  if (file.mac === null) return { password, notice: 'Warning: MAC is absent!' };
  const hash = hashByIdentifier(file.mac.digestOid);
  if (hash === null) return null;
  if (password === '' && verifiesPkcs12Mac(file, null, hash)) return { password: null };
  if (verifiesPkcs12Mac(file, password, hash)) return { password };
  const broken = bytesToBinaryString(utf8ToBytes(password));
  return broken !== password && verifiesPkcs12Mac(file, broken, hash) ? { password: broken, notice: 'Warning: using broken algorithm' } : null;
}

function imported(host: OpenSslHost, settings: Settings, transcript: Transcript): OpenSslResult {
  const { line, inputPassword, target } = settings;
  const refuse = (message: string): OpenSslResult => { transcript.say(message); return transcript.result(host, { path: undefined, mode: 'text' }, 1); };
  const read = readInputText(host, line.value('in'), 'binary');
  if (read.ok === false) return refuse(read.error);
  const blocked = outputRefusal(host, target);
  if (blocked !== null) return refuse(blocked);
  let file: Pkcs12File;
  try { file = parsePkcs12(fileTextToBytes(read.value)); } catch { return refuse(printErrors(host, NOT_A_PKCS12)); }
  if (inputPassword === null) return refuse("Enter Import Password:\nCan't read Password");
  if (line.has('info') && file.mac !== null) {
    transcript.say(`MAC: ${objectLongName(file.mac.digestOid)}, Iteration ${file.mac.iterations}`);
    transcript.say(`MAC length: ${file.mac.digest.length}, salt length: ${file.mac.salt.length}`);
  }
  let password: string | null = inputPassword;
  if (!line.has('nomacver')) {
    const verdict = authenticated(file, inputPassword);
    if (verdict === null) return refuse('Mac verify error: invalid password?');
    if (verdict.notice !== undefined) transcript.say(verdict.notice);
    password = verdict.password;
  }
  const failure = new BagPrinter(host, settings, transcript, password).printFile(file);
  if (failure !== null) transcript.say(withErrors(host, 'Error outputting keys and certificates', failure));
  return transcript.result(host, target, failure === null ? 0 : 1);
}

class BagPrinter {
  constructor(
    private readonly host: OpenSslHost, private readonly settings: Settings, private readonly transcript: Transcript, private readonly password: string | null,
  ) {}

  printFile(file: Pkcs12File): readonly QueuedError[] | null {
    for (const safe of file.safes) {
      if (safe.encryption === null) this.inform('PKCS7 Data');
      else this.inform(`PKCS7 Encrypted data: ${algorithmText(safe.encryption)}`);
      const refusal = safe.encryption === null ? null : this.decryptionRefusal(safe.encryption);
      if (refusal !== null) return refusal;
      let bags: readonly Pkcs12Bag[];
      try { bags = pkcs12Bags(safe, this.password); } catch {
        return [BAD_DECRYPT, PKCS12_CIPHERFINAL];
      }
      const failure = this.printBags(bags);
      if (failure !== null) return failure;
    }
    return null;
  }

  private inform(text: string): void {
    if (this.settings.line.has('info')) this.transcript.say(text);
  }

  private omits(name: string): boolean {
    return this.settings.line.has(name) || this.settings.line.has('noout');
  }

  private decryptionRefusal(algorithm: DerNode): readonly QueuedError[] | null {
    const needed = legacyAlgorithmOf(oidValue(children(algorithm)[0]));
    return needed === null || this.settings.legacy ? null : [fetchUnsupported(needed.algorithm, needed.properties)];
  }

  private printBags(bags: readonly Pkcs12Bag[]): readonly QueuedError[] | null {
    for (const bag of bags) {
      const failure = this.printBag(bag);
      if (failure !== null) return failure;
    }
    return null;
  }

  private printBag(bag: Pkcs12Bag): readonly QueuedError[] | null {
    switch (bag.type) {
      case PKCS12_BAG.key:
        this.inform('Key bag');
        return this.omits('nokeys') ? null : this.printKey(bag);
      case PKCS12_BAG.shroudedKey: {
        const [algorithm] = children(bag.value);
        this.inform(`Shrouded Keybag: ${algorithmText(algorithm)}`);
        return this.omits('nokeys') ? null : this.decryptionRefusal(algorithm) ?? this.printKey(bag);
      }
      case PKCS12_BAG.certificate: {
        this.inform('Certificate bag');
        const isClient = bag.attributes?.some((entry) => entry.oid === OID_LOCAL_KEY_ID) === true;
        if (this.omits('nocerts') || this.settings.line.has(isClient ? 'cacerts' : 'clcerts')) return null;
        this.transcript.print(attributesText(bag.attributes, 'Bag Attributes'));
        const certificate = certificateOfBag(bag);
        if (certificate !== null) this.transcript.print(certificateNameText(certificate) + certToPem(certificate));
        return null;
      }
      case PKCS12_BAG.safeContents:
        this.inform('Safe Contents bag');
        this.transcript.print(attributesText(bag.attributes, 'Bag Attributes'));
        return this.printBags(nestedPkcs12Bags(bag));
      case PKCS12_BAG.secret: {
        this.inform('Secret bag');
        const [type, value] = children(bag.value);
        this.transcript.print(attributesText(bag.attributes, 'Bag Attributes'));
        this.transcript.say(`Bag Type: ${objectLongName(oidValue(type))}\nBag Value: `);
        this.transcript.print(attributeValueText(children(value)[0]));
        return null;
      }
      default:
        this.transcript.say(`Warning unsupported bag type: ${objectLongName(bag.type)}`);
        return null;
    }
  }

  private printKey(bag: Pkcs12Bag): readonly QueuedError[] | null {
    this.transcript.print(attributesText(bag.attributes, 'Bag Attributes'));
    let info: ReturnType<typeof keyInfoOfBag>;
    try { info = keyInfoOfBag(bag, this.password); } catch (error) {
      if (error instanceof DerError) return [];
      return [BAD_DECRYPT, PKCS12_CIPHERFINAL];
    }
    this.transcript.print(attributesText(info.attributes, 'Key Attributes'));
    const { cipher, outputPassword } = this.settings;
    if (cipher !== null && outputPassword === null) {
      this.transcript.say('Enter PEM pass phrase:');
      return PEM_PASS_PHRASE_UNREADABLE;
    }
    this.transcript.print(writtenPrivateKey(this.host, info.key, { cipher, passPhrase: outputPassword, traditional: false }));
    return null;
  }
}

const spacedHex = (bytes: Uint8Array): string => (bytesToHex(bytes).toUpperCase().match(/../g) ?? []).map((pair) => `${pair} `).join('');

function attributeValueText(value: DerNode): string {
  if (value.tag === 0x1e) return `${bmpText(value.content)}\n`;
  if (value.tag === TAG.UTF8_STRING) return `${bytesToFileText(value.content)}\n`;
  if (value.tag === TAG.OCTET_STRING) return `${spacedHex(value.content)}\n`;
  if (value.tag === TAG.BIT_STRING) return `${spacedHex(value.content.slice(1))}\n`;
  return `<Unsupported tag ${value.tag & 0x1f}>\n`;
}

function attributesText(attributes: readonly Pkcs12Attribute[] | null, name: string): string {
  if (attributes === null) return `${name}: <No Attributes>\n`;
  if (attributes.length === 0) return `${name}: <Empty Attributes>\n`;
  return `${name}\n${attributes.map(({ oid, values }) => (
    `    ${objectLongName(oid)}: ${values.length === 0 ? '<No Values>\n' : values.map(attributeValueText).join('')}`)).join('')}`;
}

function algorithmText(algorithm: DerNode): string {
  const [identifier, parameters] = children(algorithm);
  const oid = oidValue(identifier);
  if (oid !== OID_PBES2) return `${objectLongName(oid)}, Iteration ${integerValue(children(parameters)[1])}`;
  const [derivation, encryption] = children(parameters);
  const [function_, settings] = children(derivation);
  const kdf = oidValue(function_);
  const shown = `${objectLongName(oid)}, ${objectLongName(kdf)}, ${objectShortName(oidValue(children(encryption)[0]))}`;
  const fields = children(settings);
  if (kdf === OID_PBKDF2) {
    const prf = fields.find((field) => field.tag === TAG.SEQUENCE);
    return `${shown}, Iteration ${integerValue(fields[1])}, PRF ${prf === undefined ? 'hmacWithSHA1' : objectShortName(oidValue(children(prf)[0]))}`;
  }
  if (kdf !== OID_SCRYPT) return shown;
  const [cost, blockSize, parallelism] = fields.slice(1, 4).map((field) => String(integerValue(field)));
  return `${shown}, Salt length: ${fields[0].content.length}, Cost(N): ${cost}, Block size(r): ${blockSize}, Parallelism(p): ${parallelism}`;
}

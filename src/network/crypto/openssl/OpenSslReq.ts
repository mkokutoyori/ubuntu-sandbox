import { missingOutputPassPhrase } from './MissingPassPhrase';
import { bitLength, materialToPublicKey } from '@/crypto/rsa';
import { buildCertificateRequest, verifyCertificateRequest } from '@/network/pki/CertificateSigningRequest';
import { parseDer, type DerNode } from '@/network/pki/der/Asn1';
import { requestExtensionNodes, requestSubjectNode } from '@/network/pki/der/CsrDer';
import { embeddedName, nameStyleFrom, titledName } from '@/network/pki/der/NamePrinting';
import { subjectNameDerOf, type ExtensionNode } from '@/network/pki/der/X509Der';
import { attributeTypeNamed, renderDistinguishedName, type NameAttribute } from '@/network/pki/der/DistinguishedName';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { certToPem, csrToPem, derFromPem, pemToCsr, publicKeyToPem, type CertificateRequest, type RequestAttribute } from '@/network/pki/pem';
import { publicKeyOf, type PkiPrivateKey, type PkiSignatureAlgorithm } from '@/network/pki/PkiKeyPair';
import { signatureScheme } from '@/network/pki/signatureAlgorithms';
import { signCertificate, type X509Certificate } from '@/network/pki/X509Certificate';
import { chosenSignatureAlgorithm, verificationParameterRefusal } from './OpenSslCertificateSigning';
import { certificateText, textViewFrom } from './OpenSslCertificateText';
import { OPENSSL_DEFAULT_CONFIG } from './OpenSslConfigFile';
import { findDigest } from './OpenSslDigests';
import { keyMismatchErrors, noStartLine, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, loaded, readInputText, refused, type Loaded } from './OpenSslIo';
import { generateRequestKey } from './OpenSslKeyCommands';
import { inputPem, loadCertificate, loadPrivateKey, passPhraseFailure, passPhraseSource, writtenPrivateKey } from './OpenSslKeys';
import {
  HELP_OPTION, more, option, parseCommandLine, parseLong, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type CommandLine, type OptionTable,
} from './OpenSslOptions';
import { nameFromOption } from './OpenSslSubject';
import {
  certificateRequestText, copiedExtensions, sectionExtensions, serialFrom, UNKNOWN_SIGNATURE_ALGORITHM, type ExtensionCopying,
} from './OpenSslX509';
import { createConfiguredObjects } from './ConfiguredObjects';
import { configString, readConfiguration, type ConfigFile } from './OpenSslConfig';
import { buildExtensions, typedExtensions, withKeyIdentifiers, type ExtensionContext } from './X509v3Config';

export const REQ_TABLE: OptionTable = { prog: 'req', entries: [
  section('General'),
  HELP_OPTION,
  option('engine', 's', 'Use engine, possibly a hardware device'),
  option('keygen_engine', 's', 'Specify engine to be used for key generation operations'),
  option('in', '<', 'X.509 request input file (default stdin)'),
  option('inform', 'F', 'Input format - DER or PEM'),
  option('verify', '-', 'Verify self-signature on the request'),
  section('Certificate'),
  option('new', '-', 'New request'),
  option('config', '<', 'Request template file'),
  option('section', 's', 'Config section to use (default "req")'),
  option('utf8', '-', 'Input characters are UTF8 (default ASCII)'),
  option('nameopt', 's', 'Certificate subject/issuer name printing options'),
  option('reqopt', 's', 'Various request text options'),
  option('text', '-', 'Text form of request'),
  option('x509', '-', 'Output an X.509 certificate structure instead of a cert request'),
  option('CA', '<', 'Issuer cert to use for signing a cert, implies -x509'),
  option('CAkey', 's', 'Issuer private key to use with -CA; default is -CA arg'),
  more('(Required by some CA\'s)'),
  option('subj', 's', 'Set or modify subject of request or cert'),
  option('subject', '-', 'Print the subject of the output request or cert'),
  option('multivalue-rdn', '-', 'Deprecated; multi-valued RDNs support is always on.'),
  option('days', 'p', 'Number of days cert is valid for'),
  option('set_serial', 's', 'Serial number to use'),
  option('copy_extensions', 's', 'copy extensions from request when using -x509'),
  option('addext', 's', 'Additional cert extension key=value pair (may be given more than once)'),
  option('extensions', 's', 'Cert extension section (override value in config file)'),
  option('reqexts', 's', 'Request extension section (override value in config file)'),
  option('precert', '-', 'Add a poison extension to the generated cert (implies -new)'),
  section('Keys and Signing'),
  option('key', 's', 'Key for signing, and to include unless -in given'),
  option('keyform', 'f', 'Key file format (ENGINE, other values ignored)'),
  option('pubkey', '-', 'Output public key'),
  option('keyout', '>', 'File to write private key to'),
  option('passin', 's', 'Private key and certificate password source'),
  option('passout', 's', 'Output file pass phrase source'),
  option('newkey', 's', 'Generate new key with [<alg>:]<nbits> or <alg>[:<file>] or param:<file>'),
  option('pkeyopt', 's', 'Public key options as opt:value'),
  option('sigopt', 's', 'Signature parameter in n:v form'),
  option('vfyopt', 's', 'Verification parameter in n:v form'),
  option('', '-', 'Any supported digest'),
  section('Output'),
  option('out', '>', 'Output file'),
  option('outform', 'F', 'Output format - DER or PEM'),
  option('batch', '-', 'Do not ask anything during request generation'),
  option('verbose', '-', 'Verbose output'),
  option('noenc', '-', 'Don\'t encrypt private keys'),
  option('nodes', '-', 'Don\'t encrypt private keys; deprecated'),
  option('noout', '-', 'Do not output REQ'),
  option('newhdr', '-', 'Output "NEW" in the header lines'),
  option('modulus', '-', 'RSA modulus'),
  ...RANDOM_OPTIONS,
  ...PROVIDER_OPTIONS,
] };

const REQUEST_SECTION = 'req';
const DEFAULT_DAYS = 30;
const DAY_MS = 86_400_000;
const DEFAULT_KEY_BITS = 2048;

export interface RequestPrompt {
  readonly text: string;
  readonly type: string;
  readonly defaultValue: string;
  readonly minimum: number;
  readonly maximum: number;
}

export const REQUEST_INTRODUCTION: readonly string[] = [
  'You are about to be asked to enter information that will be incorporated',
  'into your certificate request.',
  'What you are about to enter is what is called a Distinguished Name or a DN.',
  'There are quite a few fields but you can leave some blank',
  'For some fields there will be a default value,',
  "If you enter '.', the field will be left blank.",
  '-----',
];

export const ATTRIBUTES_INTRODUCTION: readonly string[] = [
  '', "Please enter the following 'extra' attributes", 'to be sent with your certificate request',
];

export function configPathOf(configured: string | undefined, host: { environmentVariable?(name: string): string | null }): string {
  return configured ?? host.environmentVariable?.('OPENSSL_CONF') ?? OPENSSL_DEFAULT_CONFIG;
}

function attributeTypeOf(written: string): string | null {
  const name = written.replace(/^[^.:,]*[.:,](?=.)/, '').replace(/^\+/, '');
  return attributeTypeNamed(name) ?? null;
}

const PROMPT_SETTINGS = /_(min|max|default|value)$/;
const REQUEST_ATTRIBUTE_TYPES: ReadonlySet<string> = new Set(['challengePassword', 'unstructuredName']);

function promptsOf(config: ConfigFile, sectionName: string, typeOf: (name: string) => string | null): RequestPrompt[] {
  const limit = (name: string): number => {
    const text = configString(config, sectionName, name);
    return text === undefined ? -1 : parseLong(text) ?? -1;
  };
  return (config.sections.get(sectionName) ?? []).flatMap(([name, text]) => {
    const type = PROMPT_SETTINGS.test(name) ? null : typeOf(name);
    if (type === null) return [];
    return [{ text, type, defaultValue: configString(config, sectionName, `${name}_default`) ?? '', minimum: limit(`${name}_min`), maximum: limit(`${name}_max`) }];
  });
}

export interface RequestQuestions { readonly names: readonly RequestPrompt[]; readonly attributes: readonly RequestPrompt[] }

export function requestQuestions(config: ConfigFile): RequestQuestions | null {
  if (configString(config, REQUEST_SECTION, 'prompt') === 'no') return null;
  const attributes = configString(config, REQUEST_SECTION, 'attributes');
  return {
    names: promptsOf(config, configString(config, REQUEST_SECTION, 'distinguished_name') ?? '', attributeTypeOf),
    attributes: attributes === undefined ? [] : promptsOf(config, attributes, (name) => (REQUEST_ATTRIBUTE_TYPES.has(name) ? name : null)),
  };
}

export function answerRefusal(prompt: RequestPrompt, answer: string): string | null {
  if (prompt.minimum > 0 && answer.length < prompt.minimum) return `String too short, must be at least ${prompt.minimum} bytes long`;
  if (prompt.maximum >= 0 && answer.length > prompt.maximum) return `String too long, must be at most ${prompt.maximum} bytes long`;
  return null;
}

interface RequestIdentity { readonly subject: string; readonly attributes: readonly RequestAttribute[]; readonly transcript: string }

function askedIdentity(host: OpenSslHost, questions: RequestQuestions, batch: boolean, withAttributes: boolean): RequestIdentity | { readonly refusal: string } {
  let transcript = batch ? '' : REQUEST_INTRODUCTION.map((line) => `${line}\n`).join('');
  const input = batch ? '' : host.stdin() ?? '';
  let at = 0;
  const nextLine = (): string | null => {
    if (batch) return '\n';
    if (at >= input.length) return null;
    const end = input.indexOf('\n', at);
    const line = end < 0 ? input.slice(at) : input.slice(at, end + 1);
    at += line.length;
    return line;
  };
  const answerTo = (prompt: RequestPrompt): string | null => {
    for (;;) {
      if (!batch) transcript += `${prompt.text} [${prompt.defaultValue}]:`;
      const line = nextLine();
      if (line === null) return null;
      if (!line.endsWith('\n')) { transcript += 'Missing newline at end of input\n'; return null; }
      const typed = line.slice(0, -1);
      if (typed === '.') return '';
      const answer = typed === '' ? prompt.defaultValue : typed;
      if (answer === '') return '';
      const refusal = answerRefusal(prompt, answer);
      if (refusal === null) return answer;
      transcript += `${refusal}\n`;
      if (batch) return null;
    }
  };
  const failure = (text = ''): { readonly refusal: string } => ({ refusal: `${transcript}${text}Error making certificate request` });
  if (questions.names.length === 0) return failure('No template, please set one up.\n');
  const gather = (prompts: readonly RequestPrompt[]): NameAttribute[] | null => {
    const gathered: NameAttribute[] = [];
    for (const prompt of prompts) {
      const value = answerTo(prompt);
      if (value === null) return null;
      if (value !== '') gathered.push({ type: prompt.type, value });
    }
    return gathered;
  };
  const names = gather(questions.names);
  if (names === null) return failure();
  if (names.length === 0) return failure('Error: No objects specified in config file\n');
  if (!withAttributes) return { subject: renderDistinguishedName(names), attributes: [], transcript };
  if (!batch && questions.attributes.length > 0) transcript += ATTRIBUTES_INTRODUCTION.map((line) => `${line}\n`).join('');
  const attributes = gather(questions.attributes);
  return attributes === null ? failure() : { subject: renderDistinguishedName(names), attributes, transcript };
}

function configuredIdentity(config: ConfigFile, withAttributes: boolean): RequestIdentity | { readonly refusal: string } {
  const names = (config.sections.get(configString(config, REQUEST_SECTION, 'distinguished_name') ?? '') ?? []).map(([name, value]) => ({ type: attributeTypeOf(name), value }));
  if (names.some(({ type }) => type === null)) return { refusal: 'Error making certificate request' };
  if (names.length === 0) return { refusal: 'Error: No objects specified in config file\nError making certificate request' };
  const attributes = (config.sections.get(configString(config, REQUEST_SECTION, 'attributes') ?? '') ?? []).map(([type, value]) => ({ type, value }));
  return { subject: renderDistinguishedName(names as NameAttribute[]), attributes: withAttributes ? attributes : [], transcript: '' };
}

function additionalEntries(line: CommandLine): readonly (readonly [string, string])[] | { readonly duplicate: string } {
  const entries: [string, string][] = [];
  for (const given of line.values('addext')) {
    const equals = given.indexOf('=');
    const name = given.slice(0, Math.max(equals, 0)).trim();
    if (name === '' || entries.some(([known]) => known === name)) return { duplicate: given };
    entries.push([name, given.slice(equals + 1).trim()]);
  }
  return entries;
}

const NO_CONFIG: ConfigFile = { sections: new Map() };

interface ExtensionSections { readonly config: ConfigFile; readonly section: string | undefined; readonly added: readonly (readonly [string, string])[] }

function extensionProblem(host: OpenSslHost, { config, section: name, added }: ExtensionSections, kind: 'x509' | 'request'): string | null {
  if (name !== undefined) {
    const checked = buildExtensions(config.sections.get(name) ?? [], config, { checkOnly: true, readFile: (path) => host.readFile(path) }, name);
    if (checked.ok === false) return withErrors(host, `Error checking ${kind} extension section ${name}`, checked.queue);
    if (!config.sections.has(name)) return `Error checking ${kind} extension section ${name}`;
  }
  const checked = buildExtensions(added, NO_CONFIG, { checkOnly: true });
  return checked.ok === false ? withErrors(host, 'Error checking extensions defined using -addext', checked.queue) : null;
}

function requestedExtensions(
  host: OpenSslHost, { config, section: name, added }: ExtensionSections, kind: 'x509' | 'request', context: ExtensionContext, present: readonly ExtensionNode[],
): Loaded<readonly ExtensionNode[]> {
  const fromSection = name === undefined ? loaded(present) : sectionExtensions(host, { config, section: name }, context, present, `${kind} extensions`);
  if (fromSection.ok === false) return fromSection;
  const fromOptions = buildExtensions(added, NO_CONFIG, context, 'default', fromSection.value);
  return fromOptions.ok === false ? refused(withErrors(host, 'Error adding extensions defined via -addext', fromOptions.queue)) : loaded(fromOptions.nodes);
}

const PRECERTIFICATE_POISON: ExtensionNode = { oid: '1.3.6.1.4.1.11129.2.4.3', critical: true, value: new Uint8Array(0) };

const WRONG_PUBLIC_KEY: QueuedError = {
  code: 0x068000c8, library: 'asn1 encoding routines', routine: 'ASN1_item_verify_ctx', reason: 'wrong public key type',
  file: '../crypto/asn1/a_verify.c', line: 178,
};

interface Issuing { readonly issuer: X509Certificate | null; readonly key: PkiPrivateKey }


function issuerFor(host: OpenSslHost, line: CommandLine, passPhrase: string | null, own: PkiPrivateKey | null, notices: string[]): Loaded<Issuing> {
  const caPath = line.value('CA');
  const caKeyPath = line.value('CAkey') ?? caPath;
  if (caPath === undefined) {
    if (caKeyPath !== undefined) notices.push('Warning: Ignoring -CAkey option since no -CA option is given');
    return own === null ? refused('Must provide a signature key using -key or provide -CA / -CAkey') : loaded({ issuer: null, key: own });
  }
  const key = loadPrivateKey(host, caKeyPath, passPhrase, caKeyPath === caPath ? 'issuer private key from -CA arg' : 'issuer private key from -CAkey arg');
  if (key.ok === false) return key;
  const issuer = loadCertificate(host, caPath, 'issuer cert from -CA arg');
  if (issuer.ok === false) return issuer;
  return privateKeyPairsWith(issuer.value.publicKey, key.value)
    ? loaded({ issuer: issuer.value, key: key.value })
    : refused(withErrors(host, 'Issuer CA certificate and key do not match', keyMismatchErrors(issuer.value.publicKey, key.value)));
}

export function runReq(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(REQ_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const added = additionalEntries(line);
  if ('duplicate' in added) return line.usageError(`Duplicate extension: ${added.duplicate}`);
  if (line.unknown !== null && findDigest(line.unknown) === null) return line.usageError(`req: Unknown option or message digest: ${line.unknown}`);
  const style = nameStyleFrom(line.values('nameopt'));
  const view = textViewFrom(line.values('reqopt'));
  if (style === null || view === null) return line.usageError();
  const nameText = (name: DerNode): string => embeddedName(name, style, 12);
  const makesCertificate = line.has('x509') || line.value('CA') !== undefined;
  const makesRequest = line.has('new') || line.has('precert') || line.value('newkey') !== undefined || (makesCertificate && line.value('in') === undefined);
  const notices: string[] = [];
  const refuse = (text: string): OpenSslResult => fail([...notices, text].filter((entry) => entry !== '').join('\n'));

  if (!makesCertificate && line.value('days') !== undefined) notices.push('Ignoring -days without -x509; not generating a certificate');
  const copies = line.value('copy_extensions');
  if (copies !== undefined && !['none', 'copy', 'copyall'].includes(copies)) return refuse(`Invalid extension copy option: "${copies}"`);
  const passIn = passPhraseSource(host, line.value('passin'));
  if (passIn.ok === false) return refuse(passPhraseFailure(host, line.value('passin')!, 'Error getting passwords', passIn.error));
  const passOut = passPhraseSource(host, line.value('passout'));
  if (passOut.ok === false) return refuse(passPhraseFailure(host, line.value('passout')!, 'Error getting passwords', passOut.error));

  const configPath = configPathOf(line.value('config'), host);
  if (line.has('verbose')) notices.push(`Using configuration from ${configPath}`);
  const configuration = readConfiguration(host, 'req', configPath);
  if (configuration.ok === false) return refuse(configuration.error);
  const config = configuration.value;
  const objects = createConfiguredObjects(host, config);
  if (objects !== null) return refuse(withErrors(host, objects.message, objects.errors));
  const settings = (name: string): string | undefined => configString(config, line.value('section') ?? REQUEST_SECTION, name);
  const digest = line.unknown ?? settings('default_md') ?? null;
  const signatureFor = (signer: PkiPrivateKey): Loaded<PkiSignatureAlgorithm> => chosenSignatureAlgorithm(host, { key: signer, digest, options: line.values('sigopt') });
  const certificateSections: ExtensionSections = { config, section: line.value('extensions') ?? settings('x509_extensions'), added };
  const requestSections: ExtensionSections = { config, section: line.value('reqexts') ?? settings('req_extensions'), added };
  const problem = extensionProblem(host, certificateSections, 'x509') ?? extensionProblem(host, requestSections, 'request');
  if (problem !== null) return refuse(problem);

  const keyPath = line.value('key');
  let key: PkiPrivateKey | null = null;
  if (keyPath !== undefined) {
    const read = loadPrivateKey(host, keyPath, passIn.value ?? settings('input_password') ?? null);
    if (read.ok === false) return refuse(read.error);
    key = read.value;
  }
  let trace = '';
  if (makesRequest && key === null) {
    const generated = generateRequestKey(host, line.value('newkey'), line.values('pkeyopt'), parseLong(settings('default_bits') ?? '') ?? DEFAULT_KEY_BITS);
    if ('refusal' in generated) return refuse(generated.refusal);
    key = generated.key;
    trace = generated.trace;
  }
  const keyOut = line.value('keyout') ?? (keyPath === undefined ? settings('default_keyfile') : undefined);
  let printedKey = '';
  if (key !== null && (keyPath === undefined || keyOut !== undefined)) {
    const encrypts = !line.has('noenc') && !line.has('nodes') && (settings('encrypt_rsa_key') ?? settings('encrypt_key')) !== 'no';
    const passPhrase = passOut.value ?? settings('output_password') ?? null;
    if (encrypts && passPhrase === null) return refuse(trace + missingOutputPassPhrase(host, 'req'));
    const pem = writtenPrivateKey(host, key, { cipher: encrypts ? 'aes-256-cbc' : null, passPhrase, traditional: false });
    const written = finishWith(host, { path: keyOut, mode: 'text', ownerOnly: 'req' }, pem);
    if (written.exitCode !== 0) return refuse(trace + written.stderr);
    printedKey = written.output;
    notices.push(`${trace}-----`);
  }

  let identity: RequestIdentity | null = null;
  const subjectText = line.value('subj');
  if (subjectText !== undefined) {
    const given = nameFromOption('req', subjectText);
    if ('refusal' in given) return refuse(given.refusal);
    notices.push(...given.warnings);
    identity = { subject: given.subject, attributes: [], transcript: '' };
  }

  let request: CertificateRequest | null = null;
  if (!makesRequest) {
    const read = readInputText(host, line.value('in'));
    if (read.ok === false) return refuse(`${read.error}\nUnable to load X509 request`);
    request = pemToCsr(inputPem(read.value, 'CERTIFICATE REQUEST'));
    if (request === null) return refuse(withErrors(host, 'Unable to load X509 request', [noStartLine('CERTIFICATE REQUEST')]));
  }

  let certificate: X509Certificate | null = null;
  if (makesRequest || makesCertificate) {
    const authority = makesCertificate ? issuerFor(host, line, passIn.value, key, notices) : null;
    if (authority !== null && authority.ok === false) return refuse(authority.error);
    const issuing = authority !== null && authority.ok ? authority.value : null;
    if (request === null && identity === null) {
      const questions = requestQuestions(config);
      const asked = questions === null ? configuredIdentity(config, !makesCertificate)
        : askedIdentity(host, questions, line.has('batch') || settings('batch') === 'yes', !makesCertificate);
      if ('refusal' in asked) return refuse(asked.refusal);
      identity = asked;
      if (asked.transcript !== '') notices.push(asked.transcript.replace(/\n$/, ''));
    }
    if (issuing !== null) {
      const serial = serialFrom(line.value('set_serial'), host);
      if (serial === null) return line.usageError();
      if (line.value('in') !== undefined && copies === undefined) notices.push('Warning: No -copy_extensions given; ignoring any extensions in the request');
      const publicKey = request?.publicKey ?? publicKeyOf(key!);
      const subject = identity?.subject ?? request!.subject;
      const selfSigned = privateKeyPairsWith(publicKey, issuing.key);
      if (issuing.issuer === null && !selfSigned) notices.push('Warning: Signature key and public key of cert do not match');
      const issuerName = issuing.issuer?.subject ?? request?.subject ?? subject;
      const context: ExtensionContext = {
        subject: { name: subject, publicKey }, selfSigned,
        ...(issuing.issuer === null ? { ownIssuer: { name: issuerName, serialNumber: serial, signingKey: publicKeyOf(issuing.key) } } : { issuer: issuing.issuer }),
      };
      const inherited = request === null ? [] : copiedExtensions([], requestExtensionNodes(request), copies as ExtensionCopying | undefined);
      const extensions = requestedExtensions(host, certificateSections, 'x509', context, inherited);
      if (extensions.ok === false) return refuse(extensions.error);
      const notBefore = host.now();
      const poisoned = line.has('precert') ? [...extensions.value, PRECERTIFICATE_POISON] : extensions.value;
      const typed = typedExtensions(withKeyIdentifiers(poisoned, context));
      const algorithm = signatureFor(issuing.key);
      if (algorithm.ok === false) return refuse(algorithm.error);
      certificate = signCertificate({
        version: 3, serialNumber: serial, subject, issuer: issuerName, notBefore,
        notAfter: notBefore + (parseLong(line.value('days') ?? '') ?? DEFAULT_DAYS) * DAY_MS,
        publicKey, signatureAlgorithm: algorithm.value, ...(typed === undefined ? {} : { extensions: typed }),
      }, issuing.key);
      request ??= { subject, publicKey } as CertificateRequest;
    } else {
      const pair = { publicKey: publicKeyOf(key!), privateKey: key! };
      const extensions = requestedExtensions(host, requestSections, 'request', { subject: { name: identity!.subject, publicKey: pair.publicKey } }, []);
      if (extensions.ok === false) return refuse(extensions.error);
      const algorithm = signatureFor(key!);
      if (algorithm.ok === false) return refuse(algorithm.error);
      request = buildCertificateRequest(identity!.subject, pair, undefined, typedExtensions(extensions.value), identity!.attributes, algorithm.value);
    }
  } else if (identity !== null) {
    request = { ...request!, subject: identity.subject };
  }

  if (line.has('verify') && request!.signature !== undefined) {
    const parameter = verificationParameterRefusal(line.values('vfyopt'));
    if (parameter !== null) return refuse(parameter);
    if (key !== null && publicKeyOf(key).algorithm !== request!.publicKey.algorithm) return refuse(withErrors(host, '', [WRONG_PUBLIC_KEY]).replace(/^\n/, ''));
    if (signatureScheme(request!.signatureAlgorithm)?.signOnly === true) return refuse(withErrors(host, '', [UNKNOWN_SIGNATURE_ALGORITHM]));
    const verified = verifyCertificateRequest(key === null ? request! : { ...request!, publicKey: publicKeyOf(key) });
    notices.push(`Certificate request self-signature verify ${verified ? 'OK' : 'failure'}`);
  }

  const subjectOf = certificate ?? request!;
  const rsa = materialToPublicKey(subjectOf.publicKey.material);
  let content = '';
  if (line.has('pubkey')) content += publicKeyToPem(request!.publicKey);
  if (line.has('text')) content += (certificate === null ? certificateRequestText(request!, nameText, view) : certificateText(certificate, nameText, view)).map((row) => `${row}\n`).join('');
  if (line.has('subject')) content += titledName('subject=', certificate === null ? requestSubjectNode(request!) : parseDer(subjectNameDerOf(certificate)), style);
  if (line.has('modulus')) content += `Modulus=${rsa === null ? 'Wrong Algorithm type' : rsa.n.toString(16).toUpperCase().padStart(Math.ceil(bitLength(rsa.n) / 8) * 2, '0')}\n`;
  if (!line.has('noout')) {
    const pem = certificate !== null ? certToPem(certificate)
      : line.has('newhdr') ? csrToPem(request!).replace(/(BEGIN|END) /g, '$1 NEW ') : csrToPem(request!);
    content += line.wantsDer() ? derFromPem(pem) ?? '' : pem;
  }
  if (content === '') return { output: printedKey, stderr: notices.join('\n'), exitCode: 0 };
  const path = line.value('out');
  const appended = path !== undefined && path === keyOut ? host.readFile(path) ?? '' : '';
  const written = finishWith(host, { path, mode: line.wantsDer() ? 'binary' : 'text' }, appended + content, notices.join('\n'));
  return { ...written, output: printedKey + written.output };
}

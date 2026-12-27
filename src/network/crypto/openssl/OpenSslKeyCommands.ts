import { isRawKeyAlgorithm } from '@/network/pki/rawKeys';
import { materialToPublicKey, PUBLIC_EXPONENT, type PrimeGenerationEvent } from '@/crypto/rsa';
import { materialToEcPublic } from '@/crypto/ecc';
import {
  curveListing, curveOfEngine, curveParameters, curveParametersText, openSslCurve,
} from './OpenSslCurves';
import {
  DEFAULT_RSA_BITS, ellipticKeyPair, INVALID_CURVE, KeyGeneration, RSA_MAX_MODULUS_BITS, RSA_MIN_MODULUS_BITS, rsaShapeProblem, type GenerationProblem,
} from './KeyGeneration';
import { chosenEncoding, encodingChoice, withEncoding } from './EcEncodingOptions';
import { NAMED_CURVE_ENCODING, type EcEncoding } from '@/network/pki/der/EcEncoding';
import { missingOutputPassPhrase } from './MissingPassPhrase';
import { microsoftContent, microsoftForm } from './MicrosoftKeyOutput';
import { keyParametersContent, keyParametersFrom, keyParametersText, loadKeyParameters, NO_SUPPORTED_DATA, type KeyParameters } from './KeyParameters';
import { privateKeyText, PSS_DIGEST_NAMES, publicKeyText } from './KeyText';
import { CommandSession, resultOf } from './CommandSession';
import { LIBRARY, namedError } from './namedErrors';
import { materialToDsaPublic } from '@/crypto/dsa';
import { canonicalCipherName } from '@/crypto/cipher/namedCiphers';
import {
  derFromPem, hasTraditionalForm, pemToCert, publicKeyToPem, rsaPublicKeyToPem,
} from '@/network/pki/pem';
import { PkiKeyPair, publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import {
  fetchUnsupported, KEY_SIZE_TOO_SMALL, noStartLine, withErrors,
  openFailed, type QueuedError,
} from './OpenSslErrorQueue';
import { finishWith } from './OpenSslIo';
import {
  loadPrivateKey, loadPublicKey, passPhraseFailure, passPhraseSource,
  privateKeyIsConsistent, writtenPrivateKey, type EncodedFormat,
} from './OpenSslKeys';
import {
  CONFIG_OPTION, header, HELP_OPTION, numberError, option, parameters, parseCommandLine, parseLong, PROVIDER_OPTIONS,
  RANDOM_OPTIONS, section, type CommandLine, type OptionTable,
} from './OpenSslOptions';

export const ENGINE_OPTION = option('engine', 's', 'Use engine, possibly a hardware device');

export const PROGRESS_MARKS: Readonly<Record<PrimeGenerationEvent, string>> = { 0: '.', 1: '+', 2: '*', 3: '\n' };


export function notImplemented(name: string): OpenSslResult {
  return fail(`openssl: '${name}' is not implemented in this simulator`);
}

export type CipherChoice = { readonly ok: true; readonly cipher: string | null } | { readonly ok: false; readonly result: OpenSslResult };

export function chosenCipher(host: OpenSslHost, line: CommandLine, withUsage: boolean, name = line.unknown): CipherChoice {
  if (name === null) return { ok: true, cipher: null };
  const cipher = canonicalCipherName(name);
  if (cipher !== undefined) return { ok: true, cipher };
  const usage = withUsage ? `\n${line.prog}: Use -help for summary.` : '';
  return {
    ok: false,
    result: fail(withErrors(host, `${line.prog}: Unknown cipher: ${name}${usage}`, [fetchUnsupported(`${name} : 0`, '<null>')])),
  };
}

type PassPhrases =
  | { readonly ok: true; readonly input: string | null; readonly output: string | null }
  | { readonly ok: false; readonly result: OpenSslResult };

export function passPhrases(host: OpenSslHost, input: string | undefined, output: string | undefined, summary: string): PassPhrases {
  const read = passPhraseSource(host, input);
  if (read.ok === false) return { ok: false, result: fail(passPhraseFailure(host, input!, summary, read.error)) };
  const written = passPhraseSource(host, output);
  if (written.ok === false) return { ok: false, result: fail(passPhraseFailure(host, output!, summary, written.error)) };
  return { ok: true, input: read.value, output: written.value };
}

interface KeyWriting {
  readonly cipher: string | null;
  readonly passPhrase: string | null;
  readonly traditional: boolean;
  readonly der: boolean;
}

export function keyContent(host: OpenSslHost, key: PkiPrivateKey, writing: KeyWriting): string {
  const pem = writtenPrivateKey(host, key, writing.der ? { ...writing, cipher: null } : writing);
  return writing.der ? derFromPem(pem) ?? '' : pem;
}

export function publicContent(key: PkiPublicKey, asDer: boolean): string {
  const pem = publicKeyToPem(key);
  return asDer ? derFromPem(pem) ?? '' : pem;
}

export const lines = (rows: readonly string[]): string => rows.map((row) => `${row}\n`).join('');

function evenHexadecimal(value: bigint): string {
  const digits = value.toString(16);
  return digits.length % 2 === 1 ? `0${digits}` : digits;
}

const MAXIMUM_INT = 0x7fffffff;

export const GENRSA_TABLE: OptionTable = {
  prog: 'genrsa',
  entries: [
    header('Usage: %s [options] numbits\n'),
    section('General'), HELP_OPTION, ENGINE_OPTION,
    section('Input'),
    option('3', '-', '(deprecated) Use 3 for the E value'),
    option('F4', '-', 'Use the Fermat number F4 (0x10001) for the E value'),
    option('f4', '-', 'Use the Fermat number F4 (0x10001) for the E value'),
    section('Output'),
    option('out', '>', 'Output the key to specified file'),
    option('passout', 's', 'Output file pass phrase source'),
    option('primes', 'p', 'Specify number of primes'),
    option('verbose', '-', 'Verbose output'),
    option('traditional', '-', 'Use traditional format for private keys'),
    option('', '-', 'Encrypt the output with any supported cipher'),
    ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
    parameters, option('numbits', '', 'Size of key in bits'),
  ],
};

export function runGenRsa(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(GENRSA_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 1) return line.usageError('Extra arguments given.');
  let bits = DEFAULT_RSA_BITS;
  if (line.rest.length === 1) {
    const requested = parseLong(line.rest[0]);
    if (requested === null) return fail(numberError(line.prog, line.rest[0]));
    if (Math.abs(requested) > MAXIMUM_INT) return fail(`${line.prog}: Value "${line.rest[0]}" outside integer range`);
    if (requested <= 0) return fail('');
    bits = requested;
  }
  const shape = { exponent: line.lastOf(['3', 'F4', 'f4']) === '3' ? 3n : PUBLIC_EXPONENT, primes: Number(line.value('primes') ?? 2) };
  if (bits > RSA_MAX_MODULUS_BITS) {
    return fail(`Warning: It is not recommended to use more than ${RSA_MAX_MODULUS_BITS} bit for RSA keys.\n`
      + `         Your key size is ${bits}! Larger key size may behave not as expected.\n`
      + `openssl: 'genrsa ${bits}' is not implemented in this simulator`);
  }
  const cipher = chosenCipher(host, line, false);
  if (cipher.ok === false) return cipher.result;
  const pass = passPhrases(host, undefined, line.value('passout'), 'Error getting password');
  if (pass.ok === false) return pass.result;
  if (bits < RSA_MIN_MODULUS_BITS) return fail(withErrors(host, 'Error setting RSA length', [KEY_SIZE_TOO_SMALL]));
  if (cipher.cipher !== null && pass.output === null) return fail(missingOutputPassPhrase(host, line.prog, line.has('traditional')));
  const verbose = line.has('verbose');
  let trace = verbose ? `Generating RSA key with ${bits} bits\n` : '';
  const problem = rsaShapeProblem(bits, shape);
  if (problem !== null) return fail(trace + withErrors(host, 'genrsa: Error generating RSA key', 'errors' in problem ? problem.errors : []));
  const pair = PkiKeyPair.ofRsaShape(bits, shape, verbose ? (event) => { trace += PROGRESS_MARKS[event]; } : undefined);
  if (verbose) trace += `e is ${shape.exponent} (0x${evenHexadecimal(shape.exponent)})\n`;
  const content = keyContent(host, pair.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: line.has('traditional'), der: false });
  return finishWith(host, { path: line.value('out'), mode: 'text', ownerOnly: line.prog }, content, trace);
}

export const GENPKEY_TABLE: OptionTable = {
  prog: 'genpkey',
  entries: [
    section('General'), HELP_OPTION, ENGINE_OPTION,
    option('paramfile', '<', 'Parameters file'),
    option('algorithm', 's', 'The public key algorithm'),
    option('quiet', '-', 'Do not output status while generating keys'),
    option('pkeyopt', 's', 'Set the public key algorithm option as opt:value'),
    CONFIG_OPTION,
    section('Output'),
    option('out', '>', 'Output file'),
    option('outform', 'F', 'output format (DER or PEM)'),
    option('pass', 's', 'Output file pass phrase source'),
    option('genparam', '-', 'Generate parameters, not key'),
    option('text', '-', 'Print the in text'),
    option('', '-', 'Cipher to use to encrypt the key'),
    ...PROVIDER_OPTIONS,
    header('Order of options may be important!  See the documentation.\n'),
  ],
};

const isProblem = (value: object): value is GenerationProblem => 'errors' in value || 'unimplemented' in value;

function isWritable({ pss }: PkiPrivateKey): boolean {
  const restrictions = pss?.restrictions ?? null;
  return restrictions === null || (restrictions.digest in PSS_DIGEST_NAMES && restrictions.maskDigest in PSS_DIGEST_NAMES);
}

class GenerateKeyCommand extends CommandSession {
  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) { super(); }

  run(): OpenSslResult {
    const { line, host } = this;
    if (line.rest.length > 0) return line.usageError();
    if (line.has('genparam') && line.lastOf(['genparam', 'paramfile']) === 'paramfile') return line.usageError();
    const generation = this.generation();
    for (const given of line.values('pkeyopt')) {
      const problem = generation.set(given);
      if (problem !== null) this.stop(problem, `genpkey: Error setting ${given} parameter:`, '-pkeyopt ');
    }
    const cipher = chosenCipher(host, line, true);
    if (cipher.ok === false) return cipher.result;
    if (cipher.cipher !== null && line.has('genparam')) return line.usageError();
    const pass = passPhrases(host, undefined, line.value('pass'), 'Error getting password');
    if (pass.ok === false) return pass.result;
    const asDer = line.wantsDer();
    const target = { path: line.value('out'), mode: asDer ? 'binary' as const : 'text' as const, ownerOnly: line.prog };
    let trace = '';
    const progress = (event: PrimeGenerationEvent): void => { if (!line.has('quiet')) trace += PROGRESS_MARKS[event]; };
    const random = (length: number): Uint8Array => host.randomBytes(length);
    const algorithm = line.value('algorithm') ?? 'asymmetric';
    if (line.has('genparam')) {
      const parameters = generation.parameters(random, progress);
      if (parameters === null) return this.refuse('Error writing key');
      if (isProblem(parameters)) return this.stop(parameters, `genpkey: Generating ${algorithm} key parameters failed`, '-algorithm ');
      const { ownerOnly: _private, ...open } = target;
      return finishWith(host, open, keyParametersContent(parameters, false) + (line.has('text') ? keyParametersText(parameters) : ''), trace);
    }
    const pair = generation.keyPair(random, progress);
    if (isProblem(pair)) return this.stop(pair, `genpkey: Error generating ${algorithm} key`, '-pkeyopt ');
    if (!isWritable(pair.privateKey)) return this.refuse('Error writing key');
    if (cipher.cipher !== null && pass.output === null) return this.refuse(missingOutputPassPhrase(host, line.prog));
    const content = keyContent(host, pair.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: asDer, der: asDer })
      + (line.has('text') ? lines(privateKeyText(pair.privateKey)) : '');
    return finishWith(host, target, content, trace);
  }

  private stop(problem: GenerationProblem, summary: string, context: string): never {
    if ('unimplemented' in problem) return this.refuse(notImplemented(`genpkey ${context}${problem.unimplemented}`).stderr);
    return this.refuse(withErrors(this.host, summary, problem.errors));
  }

  private generation(): KeyGeneration {
    const { line, host } = this;
    const [file, algorithm] = [line.value('paramfile'), line.value('algorithm')];
    if (file !== undefined) {
      const errno = host.readErrno(file);
      if (errno !== null) return this.refuse(withErrors(host, `Can't open parameter file ${file}`, openFailed(file, 'r', errno)));
      const parameters = keyParametersFrom(host.readFile(file) ?? '', false);
      if (parameters === null) return this.refuse(withErrors(host, `Error reading parameter file ${file}`, [NO_SUPPORTED_DATA('PEM')]));
      return algorithm === undefined ? KeyGeneration.from(parameters) : this.refuse('Algorithm already set!');
    }
    if (algorithm === undefined) return this.refuse('genpkey: Use -help for summary.');
    const generation = KeyGeneration.named(algorithm, line.has('genparam'));
    return isProblem(generation) ? this.stop(generation, `Error initializing ${algorithm} context`, '-algorithm ') : generation;
  }
}

export function runGenpkey(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(GENPKEY_TABLE, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new GenerateKeyCommand(host, parsed.line).run());
}

type GeneratedKey = { readonly key: PkiPrivateKey; readonly trace: string } | { readonly refusal: string };

function parametersOfFile(host: OpenSslHost, path: string): KeyParameters | null {
  const text = host.readFile(path) ?? '';
  const parameters = keyParametersFrom(text, false);
  if (parameters !== null) return parameters;
  const key = pemToCert(text)?.publicKey;
  if (key?.algorithm === 'dsa') return { kind: 'DSA', domain: materialToDsaPublic(key.material)! };
  return key?.algorithm === 'ecdsa'
    ? { kind: 'EC', curve: curveOfEngine(materialToEcPublic(key.material)!.curve), encoding: key.encoding ?? NAMED_CURVE_ENCODING } : null;
}

export function generateRequestKey(host: OpenSslHost, requested: string | undefined, options: readonly string[], defaultBits: number): GeneratedKey {
  const refusal = (text: string, queue: readonly QueuedError[] = []): GeneratedKey => ({ refusal: queue.length === 0 ? text : withErrors(host, text, queue) });
  const unimplemented = (name: string): GeneratedKey => ({ refusal: notImplemented(name).stderr });
  const [, name = '', detail] = /^(?:(\D[^:]*))?(?::?(.*))?$/s.exec(requested ?? '') ?? [];
  const written = name === '' ? 'RSA' : name;
  let generation: KeyGeneration | GenerationProblem;
  if (name === 'param' && detail === undefined) return refusal(`Parameter file requested but no path given: ${requested}`);
  if (detail !== undefined && detail !== '' && (name === 'param' || !/^\d/.test(detail))) {
    const errno = host.readErrno(detail);
    if (errno !== null) return refusal(`Cannot open parameter file ${detail}`, openFailed(detail, 'r', errno));
    const parameters = parametersOfFile(host, detail);
    if (parameters === null) return refusal(`Error reading parameter file ${detail}`, [NO_SUPPORTED_DATA('PEM'), noStartLine('CERTIFICATE')]);
    generation = KeyGeneration.from(parameters);
    if (name !== 'param' && generation.type !== written.toUpperCase()) return refusal('Key type does not match parameters');
  } else {
    generation = KeyGeneration.named(written);
    if (!isProblem(generation)) {
      const problem = detail ? generation.useSize(Number.parseInt(detail, 10)) : generation.type === 'RSA' || generation.type === 'RSA-PSS' ? generation.useSize(defaultBits) : null;
      if (problem !== null) return 'unimplemented' in problem ? unimplemented(`req -newkey ${requested}`) : refusal('Error setting keysize', problem.errors);
    }
  }
  if (isProblem(generation)) return 'unimplemented' in generation ? unimplemented(`req -newkey ${requested}`) : refusal('Error allocating keygen context', generation.errors);
  for (const given of options) {
    const problem = generation.set(given);
    if (problem === null) continue;
    return 'unimplemented' in problem ? unimplemented(`req -pkeyopt ${problem.unimplemented}`) : refusal(`Key parameter error "${given}"`, problem.errors);
  }
  let trace = '';
  const pair = generation.keyPair((length) => host.randomBytes(length), (event) => { trace += PROGRESS_MARKS[event]; });
  if (isProblem(pair)) return 'unimplemented' in pair ? unimplemented(`req -pkeyopt ${pair.unimplemented}`) : refusal(`req: Error generating ${written} key`, pair.errors);
  return { key: pair.privateKey, trace };
}

const NO_TRADITIONAL_FORM = namedError(LIBRARY.pem, 'unsupported public key type', 'PEM_write_bio_PrivateKey_traditional', '../crypto/pem/pem_pkey.c', 349);

export const PKEY_TABLE: OptionTable = {
  prog: 'pkey',
  entries: [
    section('General'), HELP_OPTION, ENGINE_OPTION, ...PROVIDER_OPTIONS,
    option('check', '-', 'Check key consistency'),
    option('pubcheck', '-', 'Check public key consistency'),
    section('Input'),
    option('in', 's', 'Input key'),
    option('inform', 'f', 'Key input format (ENGINE, other values ignored)'),
    option('passin', 's', 'Key input pass phrase source'),
    option('pubin', '-', 'Read only public components from key input'),
    section('Output'),
    option('out', '>', 'Output file for encoded and/or text output'),
    option('outform', 'F', 'Output encoding format (DER or PEM)'),
    option('', '-', 'Any supported cipher to be used for encryption'),
    option('passout', 's', 'Output PEM file pass phrase source'),
    option('traditional', '-', 'Use traditional format for private key PEM output'),
    option('pubout', '-', 'Restrict encoded output to public components'),
    option('noout', '-', 'Do not output the key in encoded form'),
    option('text', '-', 'Output key components in plaintext'),
    option('text_pub', '-', 'Output only public key components in text form'),
    option('ec_conv_form', 's', 'Specifies the EC point conversion form in the encoding'),
    option('ec_param_enc', 's', 'Specifies the way the EC parameters are encoded'),
  ],
};

type AnyKey = { readonly privateKey: PkiPrivateKey | null; readonly publicKey: PkiPublicKey };

function encodedFormat(line: CommandLine): EncodedFormat | undefined {
  const given = line.value('inform');
  return line.wantsDer('inform') ? 'DER' : given !== undefined && /^p(em)?$/i.test(given) ? 'PEM' : undefined;
}

export function loadKey(host: OpenSslHost, line: CommandLine, passPhrase: string | null, privateName: string, publicName: string): AnyKey | { readonly error: string } {
  const format = encodedFormat(line);
  if (line.has('pubin') || line.has('RSAPublicKey_in')) {
    const key = loadPublicKey(host, line.value('in'), publicName, format);
    return key.ok === false ? { error: key.error } : { privateKey: null, publicKey: key.value };
  }
  const key = loadPrivateKey(host, line.value('in'), passPhrase, privateName, format);
  return key.ok === false ? { error: key.error } : { privateKey: key.value, publicKey: publicKeyOf(key.value) };
}

function reencoded({ privateKey, publicKey }: AnyKey, change: (current: EcEncoding | undefined) => EcEncoding): AnyKey {
  const encoding = change((privateKey ?? publicKey).encoding);
  return { privateKey: privateKey === null ? null : withEncoding(privateKey, encoding), publicKey: withEncoding(publicKey, encoding) };
}

export function runPkey(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKEY_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const encoding = encodingChoice(line, 'ec_conv_form', 'ec_param_enc');
  if ('refusal' in encoding) return encoding.refusal;
  const warnings: string[] = [];
  const noout = line.has('noout');
  const asDer = line.wantsDer();
  const publicOnly = line.has('pubin') || line.has('pubout');
  if (line.has('text') && line.has('text_pub')) warnings.push('Warning: The -text option is ignored with -text_pub');
  if (line.has('traditional') && (noout || asDer)) warnings.push('Warning: The -traditional is ignored since there is no PEM output');
  const textPublic = line.has('text_pub') || (publicOnly && line.has('text'));
  const text = line.has('text') && !textPublic;
  const cipher = chosenCipher(host, line, true);
  if (cipher.ok === false) return cipher.result;
  if (cipher.cipher === null) {
    if (line.value('passout') !== undefined) warnings.push('Warning: The -passout option is ignored without a cipher option');
  } else if (noout || asDer) {
    return fail([...warnings, 'Error: Cipher options are supported only for PEM output'].join('\n'));
  }
  const pass = passPhrases(host, line.value('passin'), line.value('passout'), 'Error getting passwords');
  if (pass.ok === false) return pass.result;
  const loadedKey = loadKey(host, line, pass.input, 'key', 'Public Key');
  if ('error' in loadedKey) return fail([...warnings, loadedKey.error].join('\n'));
  const encodes = Object.keys(encoding).length > 0;
  if (encodes && loadedKey.publicKey.algorithm !== 'ecdsa') return fail(warnings.join('\n'));
  const key = encodes ? reencoded(loadedKey, (current) => chosenEncoding(encoding, current)) : loadedKey;
  let content = '';
  if (line.has('check') || line.has('pubcheck')) {
    const valid = line.has('check') ? key.privateKey !== null && privateKeyIsConsistent(key.privateKey) : true;
    if (!valid) return fail([...warnings, 'Key is invalid'].join('\n'));
    content += 'Key is valid\n';
  }
  if (!noout) {
    if (asDer && (text || textPublic)) return fail([...warnings, 'Error: Text output cannot be combined with DER output'].join('\n'));
    if (publicOnly || key.privateKey === null) content += publicContent(key.publicKey, asDer);
    else if (line.has('traditional') && !asDer && !hasTraditionalForm(key.privateKey)) return fail(withErrors(host, warnings.join('\n'), [NO_TRADITIONAL_FORM]));
    else {
      if (cipher.cipher !== null && pass.output === null) return fail([...warnings, missingOutputPassPhrase(host, line.prog, line.has('traditional'))].join('\n'));
      content += keyContent(host, key.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: line.has('traditional') || asDer, der: asDer });
    }
  }
  if (textPublic) content += lines(publicKeyText(key.publicKey));
  else if (text && key.privateKey !== null) content += lines(privateKeyText(key.privateKey));
  const isPrivate = (!noout && !publicOnly) || text;
  return finishWith(
    host, { path: line.value('out'), mode: asDer && !noout ? 'binary' : 'text', ...(isPrivate ? { ownerOnly: line.prog } : {}) },
    content, warnings.join('\n'),
  );
}

export const RSA_TABLE: OptionTable = {
  prog: 'rsa',
  entries: [
    section('General'), HELP_OPTION, option('check', '-', 'Verify key consistency'), option('', '-', 'Any supported cipher'), ENGINE_OPTION,
    section('Input'),
    option('in', 's', 'Input file'),
    option('inform', 'f', 'Input format (DER/PEM/P12/ENGINE'),
    option('pubin', '-', 'Expect a public key in input file'),
    option('RSAPublicKey_in', '-', 'Input is an RSAPublicKey'),
    option('passin', 's', 'Input file pass phrase source'),
    section('Output'),
    option('out', '>', 'Output file'),
    option('outform', 'f', 'Output format, one of DER PEM PVK'),
    option('pubout', '-', 'Output a public key'),
    option('RSAPublicKey_out', '-', 'Output is an RSAPublicKey'),
    option('passout', 's', 'Output file pass phrase source'),
    option('noout', '-', "Don't print key out"),
    option('text', '-', 'Print the key in text'),
    option('modulus', '-', 'Print the RSA key modulus'),
    option('traditional', '-', 'Use traditional format for private keys'),
    section('PVK'),
    option('pvk-strong', '-', "Enable 'Strong' PVK encoding level (default)"),
    option('pvk-weak', '-', "Enable 'Weak' PVK encoding level"),
    option('pvk-none', '-', "Don't enforce PVK encoding"),
    ...PROVIDER_OPTIONS,
  ],
};

function pkcs1PublicKey(key: PkiPublicKey, asDer: boolean): string {
  const pem = rsaPublicKeyToPem(key);
  return asDer ? derFromPem(pem) ?? '' : pem;
}

export function runRsa(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(RSA_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const cipher = chosenCipher(host, line, true);
  if (cipher.ok === false) return cipher.result;
  const publicInput = line.has('pubin') || line.has('RSAPublicKey_in');
  const noout = line.has('noout');
  const microsoft = microsoftForm(line);
  const pkcs1 = line.lastOf(['pubout', 'RSAPublicKey_out']) === 'RSAPublicKey_out';
  const publicOutput = pkcs1 || line.has('pubout');
  const isPrivate = (line.has('text') && !publicInput) || (!publicOutput && !noout);
  const pass = passPhrases(host, line.value('passin'), line.value('passout'), 'Error getting passwords');
  if (pass.ok === false) return pass.result;
  if (line.has('check') && publicInput) return fail('Only private keys can be checked');
  const key = loadKey(host, line, pass.input, 'private key', 'public key');
  if ('error' in key) return fail(key.error);
  if (key.publicKey.algorithm !== 'rsa') return fail('Not an RSA key');

  let content = '';
  if (line.has('text')) content += lines(key.privateKey === null ? publicKeyText(key.publicKey) : privateKeyText(key.privateKey));
  if (line.has('modulus')) content += `Modulus=${materialToPublicKey(key.publicKey.material)!.n.toString(16).toUpperCase()}\n`;
  const messages: string[] = [];
  if (line.has('check') && key.privateKey !== null) {
    if (privateKeyIsConsistent(key.privateKey)) content += 'RSA key ok\n';
    else messages.push('RSA key not ok');
  }
  const asDer = line.wantsDer();
  if (!noout) {
    messages.push('writing RSA key');
    if (microsoft !== null) {
      const written = microsoftContent(host, line, microsoft, { ...key, publicOnly: publicOutput, passPhrase: pass.output });
      if ('refusal' in written) return fail([...messages, written.refusal].join('\n'));
      content += written.content;
    } else if (publicOutput || key.privateKey === null) {
      content += pkcs1 ? pkcs1PublicKey(key.publicKey, asDer) : publicContent(key.publicKey, asDer);
    } else {
      if (cipher.cipher !== null && pass.output === null) return fail([...messages, missingOutputPassPhrase(host, line.prog, line.has('traditional'))].join('\n'));
      content += keyContent(host, key.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: line.has('traditional'), der: asDer });
    }
  }
  return finishWith(
    host, { path: line.value('out'), mode: (asDer || microsoft !== null) && !noout ? 'binary' : 'text', ...(isPrivate ? { ownerOnly: line.prog } : {}) },
    content, messages.join('\n'),
  );
}

export const EC_TABLE: OptionTable = {
  prog: 'ec',
  entries: [
    section('General'), HELP_OPTION, ENGINE_OPTION,
    section('Input'),
    option('in', 's', 'Input file'),
    option('inform', 'f', 'Input format (DER/PEM/P12/ENGINE)'),
    option('pubin', '-', 'Expect a public key in input file'),
    option('passin', 's', 'Input file pass phrase source'),
    option('check', '-', 'check key consistency'),
    option('', '-', 'Any supported cipher'),
    option('param_enc', 's', 'Specifies the way the ec parameters are encoded'),
    option('conv_form', 's', 'Specifies the point conversion form '),
    section('Output'),
    option('out', '>', 'Output file'),
    option('outform', 'F', 'Output format - DER or PEM'),
    option('noout', '-', "Don't print key out"),
    option('text', '-', 'Print the key'),
    option('param_out', '-', 'Print the elliptic curve parameters'),
    option('pubout', '-', 'Output public key, not private'),
    option('no_public', '-', 'exclude public key from private key'),
    option('passout', 's', 'Output file pass phrase source'),
    ...PROVIDER_OPTIONS,
  ],
};

export function runEc(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(EC_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const encoding = encodingChoice(line, 'conv_form', 'param_enc');
  if ('refusal' in encoding) return encoding.refusal;
  const cipher = chosenCipher(host, line, true);
  if (cipher.ok === false) return cipher.result;
  const publicInput = line.has('pubin');
  const noout = line.has('noout');
  const publicOutput = line.has('pubout') || publicInput;
  const isPrivate = (line.has('text') && !publicInput) || (!publicOutput && !noout && !line.has('param_out'));
  const pass = passPhrases(host, line.value('passin'), line.value('passout'), 'Error getting passwords');
  if (pass.ok === false) return pass.result;
  const messages = ['read EC key'];
  const loadedKey = loadKey(host, line, pass.input, 'private key', 'public key');
  if ('error' in loadedKey) return fail([...messages, loadedKey.error, 'unable to load Key'].join('\n'));
  const key = reencoded(loadedKey, (current) => ({ ...chosenEncoding(encoding, current), withPublicKey: !line.has('no_public') }));

  let content = '';
  if (line.has('text')) content += lines(key.privateKey === null ? publicKeyText(key.publicKey) : privateKeyText(key.privateKey));
  if (line.has('check')) messages.push(key.privateKey === null || privateKeyIsConsistent(key.privateKey) ? 'EC Key valid.' : 'EC Key Invalid!');
  const asDer = line.wantsDer();
  if (!noout) {
    messages.push('writing EC key');
    if (line.has('param_out')) content += curveParameters(curveOfEngine(materialToEcPublic(key.publicKey.material)!.curve), key.publicKey.encoding ?? NAMED_CURVE_ENCODING, asDer);
    else if (publicOutput || key.privateKey === null) content += publicContent(key.publicKey, asDer);
    else {
      if (isRawKeyAlgorithm(key.publicKey.algorithm)) return finishWith(host, { path: line.value('out'), mode: 'text', ownerOnly: line.prog }, content, [...messages, 'unable to write EC key'].join('\n'), 1);
      if (cipher.cipher !== null && pass.output === null) return fail([...messages, missingOutputPassPhrase(host, line.prog)].join('\n'));
      content += keyContent(host, key.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: true, der: asDer });
    }
  }
  return finishWith(
    host, { path: line.value('out'), mode: asDer && !noout ? 'binary' : 'text', ...(isPrivate ? { ownerOnly: line.prog } : {}) },
    content, messages.join('\n'),
  );
}

export const ECPARAM_TABLE: OptionTable = {
  prog: 'ecparam',
  entries: [
    section('General'), HELP_OPTION, option('list_curves', '-', "Prints a list of all curve 'short names'"), ENGINE_OPTION,
    option('genkey', '-', 'Generate ec key'),
    option('in', '<', 'Input file  - default stdin'),
    option('inform', 'F', 'Input format - default PEM (DER or PEM)'),
    option('out', '>', 'Output file - default stdout'),
    option('outform', 'F', 'Output format - default PEM'),
    section('Output'),
    option('text', '-', 'Print the ec parameters in text form'),
    option('noout', '-', 'Do not print the ec parameter'),
    option('param_enc', 's', 'Specifies the way the ec parameters are encoded'),
    section('Parameter'),
    option('check', '-', 'Validate the ec parameters'),
    option('check_named', '-', 'Check that named EC curve parameters have not been modified'),
    option('no_seed', '-', "If 'explicit' parameters are chosen do not use the seed"),
    option('name', 's', "Use the ec parameters with specified 'short name'"),
    option('conv_form', 's', 'Specifies the point conversion form '),
    ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
  ],
};

export function runEcparam(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(ECPARAM_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  if (line.has('list_curves')) return finishWith(host, { path: line.value('out'), mode: 'text' }, curveListing());
  const chosen = encodingChoice(line, 'conv_form', 'param_enc');
  if ('refusal' in chosen) return chosen.refusal;
  const name = line.value('name');
  const messages = name === 'secp256r1' ? ['using curve name prime256v1 instead of secp256r1']
    : name === 'secp192r1' ? ['using curve name prime192v1 instead of secp192r1'] : [];
  const read = name === undefined ? loadKeyParameters(host, line.value('in'), 'EC', line.wantsDer('inform')) : null;
  if (read?.ok === false) return fail(read.error);
  const curve = read === null ? openSslCurve(name!) : read.value.curve;
  if (curve === null) return fail(withErrors(host, [...messages, 'unable to generate key'].join('\n'), [INVALID_CURVE]));
  const encoding = { ...chosenEncoding(chosen, read?.value.encoding), ...(line.has('no_seed') ? { withSeed: false } : {}) };
  if (encoding.explicit && curve.engine === null) return notImplemented(`ecparam -name ${curve.name} -param_enc explicit`);
  const generating = line.has('genkey');
  if (generating && curve.engine === null) return notImplemented(`ecparam -name ${curve.name} -genkey`);
  let content = '';
  if (line.has('text')) content += curveParametersText(curve, encoding);
  if (line.has('check') || line.has('check_named')) messages.push('checking elliptic curve parameters: ok');
  const asDer = line.wantsDer();
  if (!line.has('noout') && !(asDer && generating)) content += curveParameters(curve, encoding, asDer);
  if (generating) {
    content += keyContent(host, ellipticKeyPair({ kind: 'EC', curve, encoding })!.privateKey, { cipher: null, passPhrase: null, traditional: true, der: asDer });
  }
  return finishWith(
    host, { path: line.value('out'), mode: asDer ? 'binary' : 'text', ...(generating ? { ownerOnly: line.prog } : {}) },
    content, messages.join('\n'),
  );
}

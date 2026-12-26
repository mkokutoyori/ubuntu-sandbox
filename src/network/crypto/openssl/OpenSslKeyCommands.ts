import { bytesToFileText, hexToBytes } from '@/crypto/encoding';
import { materialToPublicKey, type PrimeGenerationEvent } from '@/crypto/rsa';
import { der, unsignedIntegerBytes } from '@/network/pki/der/Asn1';
import { materialToEcPublic } from '@/crypto/ecc';
import {
  curveListing, curveOfEngine, curveParameters, curveParametersText, openSslCurve, type OpenSslCurve,
} from './OpenSslCurves';
import { keyParametersFrom } from './KeyParameters';
import { canonicalCipherName } from '@/crypto/cipher/namedCiphers';
import {
  armourDer, derFromPem, isDerText, isEncryptedPrivateKeyPem, pemToEncryptedPrivateKey, publicKeyToPem,
} from '@/network/pki/pem';
import { PkiKeyPair, publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import {
  BAD_DECRYPT, controlNotSupported, fetchUnsupported, KEY_SIZE_TOO_SMALL, noStartLine, PKCS12_CIPHERFINAL, withErrors,
  openFailed, storeOpenFailed, type QueuedError,
} from './OpenSslErrorQueue';
import { finishWith, loaded, readInputText, refused, type Loaded } from './OpenSslIo';
import {
  loadPrivateKey, loadPublicKey, passPhraseFailure, passPhraseSource, pemToPrivateKey, privateKeyInput,
  privateKeyIsConsistent, privateKeyText, publicKeyText, writtenPrivateKey,
} from './OpenSslKeys';
import {
  CONFIG_OPTION, header, HELP_OPTION, numberError, option, parameters, parseCommandLine, parseLong, PROVIDER_OPTIONS,
  RANDOM_OPTIONS, section, type CommandLine, type OptionTable,
} from './OpenSslOptions';

const ENGINE_OPTION = option('engine', 's', 'Use engine, possibly a hardware device');

const PROGRESS_MARKS: Readonly<Record<PrimeGenerationEvent, string>> = { 0: '.', 1: '+', 2: '*', 3: '\n' };

const RSA_MIN_MODULUS_BITS = 512;
const RSA_MAX_MODULUS_BITS = 16384;
const DEFAULT_RSA_BITS = 2048;

const INVALID_CURVE: QueuedError = {
  code: 0x0800008d, library: 'elliptic curve routines', routine: 'group_new_from_name', reason: 'invalid curve',
  file: '../crypto/ec/ec_lib.c', line: 1491,
};

const UNIMPLEMENTED_KEY_ALGORITHMS: ReadonlySet<string> = new Set(['RSA-PSS', 'DSA', 'DH', 'DHX', 'X25519', 'X448', 'ED448', 'SM2']);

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

function passPhrases(host: OpenSslHost, input: string | undefined, output: string | undefined, summary: string): PassPhrases {
  const read = passPhraseSource(host, input);
  if (read.ok === false) return { ok: false, result: fail(passPhraseFailure(host, input!, summary, read.error)) };
  const written = passPhraseSource(host, output);
  if (written.ok === false) return { ok: false, result: fail(passPhraseFailure(host, output!, summary, written.error)) };
  return { ok: true, input: read.value, output: written.value };
}

export const NO_OUTPUT_PASS_PHRASE = 'Enter PEM pass phrase:';

interface KeyWriting {
  readonly cipher: string | null;
  readonly passPhrase: string | null;
  readonly traditional: boolean;
  readonly der: boolean;
}

function keyContent(host: OpenSslHost, key: PkiPrivateKey, writing: KeyWriting): string {
  const pem = writtenPrivateKey(host, key, writing.der ? { ...writing, cipher: null } : writing);
  return writing.der ? derFromPem(pem) ?? '' : pem;
}

function publicContent(key: PkiPublicKey, asDer: boolean): string {
  const pem = publicKeyToPem(key);
  return asDer ? derFromPem(pem) ?? '' : pem;
}

const lines = (rows: readonly string[]): string => rows.map((row) => `${row}\n`).join('');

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
    if (requested <= 0) return fail('');
    bits = requested;
  }
  if (line.has('3')) return notImplemented('genrsa -3');
  if (line.value('primes') !== undefined && Number(line.value('primes')) !== 2) return notImplemented('genrsa -primes');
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
  if (cipher.cipher !== null && pass.output === null) return fail(NO_OUTPUT_PASS_PHRASE);
  const verbose = line.has('verbose');
  let trace = verbose ? `Generating RSA key with ${bits} bits\n` : '';
  const pair = PkiKeyPair.generate('rsa', bits, verbose ? (event) => { trace += PROGRESS_MARKS[event]; } : undefined);
  if (verbose) trace += 'e is 65537 (0x010001)\n';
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

interface GenerationSettings { bits: number; curve: string | null }

function applyGenerationOption(
  settings: GenerationSettings, algorithm: string, given: string,
): { readonly errors: readonly QueuedError[] } | { readonly unimplemented: string } | null {
  const colon = given.indexOf(':');
  if (colon < 0) return { errors: [] };
  const name = given.slice(0, colon);
  const value = given.slice(colon + 1);
  if (algorithm === 'RSA' && name === 'rsa_keygen_bits') {
    if (!/^\d+$/.test(value)) return { errors: [] };
    if (Number(value) < RSA_MIN_MODULUS_BITS) return { errors: [KEY_SIZE_TOO_SMALL] };
    if (Number(value) > RSA_MAX_MODULUS_BITS) return { unimplemented: given };
    settings.bits = Number(value);
    return null;
  }
  if (algorithm === 'RSA' && name === 'rsa_keygen_pubexp') return value === '65537' ? null : { unimplemented: given };
  if (algorithm === 'RSA' && name === 'rsa_keygen_primes') return value === '2' ? null : { unimplemented: given };
  if (algorithm === 'EC' && name === 'ec_paramgen_curve') { settings.curve = value; return null; }
  if (algorithm === 'EC' && name === 'ec_param_enc') return value === 'named_curve' ? null : { unimplemented: given };
  return { errors: [controlNotSupported(name, value)] };
}

export function runGenpkey(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(GENPKEY_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  if (line.value('paramfile') !== undefined) return notImplemented('genpkey -paramfile');
  const requested = line.value('algorithm');
  if (requested === undefined) return line.usageError();
  const algorithm = requested.toUpperCase();
  if (UNIMPLEMENTED_KEY_ALGORITHMS.has(algorithm)) return notImplemented(`genpkey -algorithm ${requested}`);
  if (algorithm !== 'RSA' && algorithm !== 'EC' && algorithm !== 'ED25519') {
    return fail(withErrors(host, `Error initializing ${requested} context`, [fetchUnsupported(`${requested} : 0`, '<null>')]));
  }
  if (line.has('genparam')) return notImplemented('genpkey -genparam');
  const settings: GenerationSettings = { bits: DEFAULT_RSA_BITS, curve: null };
  for (const given of line.values('pkeyopt')) {
    const refusal = applyGenerationOption(settings, algorithm, given);
    if (refusal === null) continue;
    if ('unimplemented' in refusal) return notImplemented(`genpkey -pkeyopt ${refusal.unimplemented}`);
    return fail(withErrors(host, `genpkey: Error setting ${given} parameter:`, refusal.errors));
  }
  const cipher = chosenCipher(host, line, true);
  if (cipher.ok === false) return cipher.result;
  const pass = passPhrases(host, undefined, line.value('pass'), 'Error getting password');
  if (pass.ok === false) return pass.result;
  let curve: OpenSslCurve | null = null;
  if (algorithm === 'EC') {
    if (settings.curve === null) return fail('genpkey: Error generating EC key');
    curve = openSslCurve(settings.curve);
    if (curve === null) return fail(withErrors(host, 'genpkey: Error generating EC key', [INVALID_CURVE]));
    if (curve.engine === null) return notImplemented(`genpkey -pkeyopt ec_paramgen_curve:${settings.curve}`);
  }
  if (cipher.cipher !== null && pass.output === null) return fail(NO_OUTPUT_PASS_PHRASE);
  let trace = '';
  const pair = algorithm === 'EC' ? ecKeyPair(curve!)
    : algorithm === 'ED25519' ? PkiKeyPair.generate('ed25519')
      : PkiKeyPair.generate('rsa', settings.bits, line.has('quiet') ? undefined : (event) => { trace += PROGRESS_MARKS[event]; });
  const asDer = line.wantsDer();
  const content = keyContent(host, pair.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: asDer, der: asDer })
    + (line.has('text') ? lines(privateKeyText(pair.privateKey)) : '');
  return finishWith(host, { path: line.value('out'), mode: asDer ? 'binary' : 'text', ownerOnly: line.prog }, content, trace);
}

type GeneratedKey = { readonly key: PkiPrivateKey; readonly trace: string } | { readonly refusal: string };

export function generateRequestKey(host: OpenSslHost, requested: string | undefined, options: readonly string[], defaultBits: number): GeneratedKey {
  const refusal = (text: string, queue: readonly QueuedError[] = []): GeneratedKey => ({ refusal: queue.length === 0 ? text : withErrors(host, text, queue) });
  const unimplemented = (name: string): GeneratedKey => ({ refusal: notImplemented(name).stderr });
  const [, name = '', detail] = /^(?:(\D[^:]*))?(?::?(.*))?$/s.exec(requested ?? '') ?? [];
  const written = name === '' ? 'RSA' : name;
  if (detail !== undefined && detail !== '' && !/^\d/.test(detail)) {
    const errno = host.readErrno(detail);
    return errno === null ? unimplemented(`req -newkey ${requested}`) : refusal(`Cannot open parameter file ${detail}`, openFailed(detail, 'r', errno));
  }
  if (name === 'param') return refusal(`Parameter file requested but no path given: ${requested}`);
  const algorithm = written.toUpperCase();
  if (UNIMPLEMENTED_KEY_ALGORITHMS.has(algorithm)) return unimplemented(`req -newkey ${requested}`);
  if (algorithm !== 'RSA' && algorithm !== 'EC' && algorithm !== 'ED25519') return refusal('Error allocating keygen context', [fetchUnsupported(`${written} : 0`, '<null>')]);
  const settings: GenerationSettings = { bits: detail ? Number.parseInt(detail, 10) : defaultBits, curve: null };
  if (algorithm === 'RSA' && settings.bits < RSA_MIN_MODULUS_BITS) return refusal('Error setting keysize', [KEY_SIZE_TOO_SMALL]);
  if (algorithm === 'RSA' && settings.bits > RSA_MAX_MODULUS_BITS) return unimplemented(`req -newkey ${requested}`);
  for (const given of options) {
    const problem = applyGenerationOption(settings, algorithm, given);
    if (problem === null) continue;
    if ('unimplemented' in problem) return unimplemented(`req -pkeyopt ${problem.unimplemented}`);
    return refusal(`Key parameter error "${given}"`, problem.errors);
  }
  if (algorithm === 'EC') {
    const curve = settings.curve === null ? null : openSslCurve(settings.curve);
    if (curve === null) return refusal(`req: Error generating ${written} key`, settings.curve === null ? [] : [INVALID_CURVE]);
    if (curve.engine === null) return unimplemented(`req -pkeyopt ec_paramgen_curve:${settings.curve}`);
    return { key: ecKeyPair(curve).privateKey, trace: '' };
  }
  if (algorithm === 'ED25519') return { key: PkiKeyPair.generate('ed25519').privateKey, trace: '' };
  let trace = '';
  const pair = PkiKeyPair.generate('rsa', settings.bits, (event) => { trace += PROGRESS_MARKS[event]; });
  return { key: pair.privateKey, trace };
}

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

function loadKey(host: OpenSslHost, line: CommandLine, passPhrase: string | null, privateName: string, publicName: string): AnyKey | { readonly error: string } {
  if (line.has('pubin')) {
    const key = loadPublicKey(host, line.value('in'), publicName);
    return key.ok === false ? { error: key.error } : { privateKey: null, publicKey: key.value };
  }
  const key = loadPrivateKey(host, line.value('in'), passPhrase, privateName);
  return key.ok === false ? { error: key.error } : { privateKey: key.value, publicKey: publicKeyOf(key.value) };
}

function unimplementedEncoding(line: CommandLine, form: string, encoding: string): string | null {
  const conversion = line.value(form);
  if (conversion !== undefined && conversion !== 'uncompressed') return `${line.prog} -${form} ${conversion}`;
  const parametersForm = line.value(encoding);
  return parametersForm !== undefined && parametersForm !== 'named_curve' ? `${line.prog} -${encoding} ${parametersForm}` : null;
}

export function runPkey(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKEY_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const encoding = unimplementedEncoding(line, 'ec_conv_form', 'ec_param_enc');
  if (encoding !== null) return notImplemented(encoding);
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
  const key = loadKey(host, line, pass.input, 'key', 'Public Key');
  if ('error' in key) return fail([...warnings, key.error].join('\n'));
  let content = '';
  if (line.has('check') || line.has('pubcheck')) {
    const valid = line.has('check') ? key.privateKey !== null && privateKeyIsConsistent(key.privateKey) : true;
    if (!valid) return fail([...warnings, 'Key is invalid'].join('\n'));
    content += 'Key is valid\n';
  }
  if (!noout) {
    if (asDer && (text || textPublic)) return fail([...warnings, 'Error: Text output cannot be combined with DER output'].join('\n'));
    if (publicOnly || key.privateKey === null) content += publicContent(key.publicKey, asDer);
    else {
      if (cipher.cipher !== null && pass.output === null) return fail([...warnings, NO_OUTPUT_PASS_PHRASE].join('\n'));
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
  const [, modulus, exponent] = key.material.split(':');
  const evenExponent = exponent.length % 2 === 1 ? `0${exponent}` : exponent;
  const encoded = bytesToFileText(der.sequence(unsignedIntegerBytes(hexToBytes(modulus)), unsignedIntegerBytes(hexToBytes(evenExponent))));
  return asDer ? encoded : armourDer(encoded, 'RSA PUBLIC KEY');
}

export function runRsa(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(RSA_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  if (line.has('RSAPublicKey_in')) return notImplemented('rsa -RSAPublicKey_in');
  if (/^(pvk|m)/i.test(line.value('outform') ?? '')) return notImplemented(`rsa -outform ${line.value('outform')}`);
  const cipher = chosenCipher(host, line, true);
  if (cipher.ok === false) return cipher.result;
  const publicInput = line.has('pubin');
  const noout = line.has('noout');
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
    if (publicOutput || key.privateKey === null) {
      content += pkcs1 ? pkcs1PublicKey(key.publicKey, asDer) : publicContent(key.publicKey, asDer);
    } else {
      if (cipher.cipher !== null && pass.output === null) return fail([...messages, NO_OUTPUT_PASS_PHRASE].join('\n'));
      content += keyContent(host, key.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: line.has('traditional'), der: asDer });
    }
  }
  return finishWith(
    host, { path: line.value('out'), mode: asDer && !noout ? 'binary' : 'text', ...(isPrivate ? { ownerOnly: line.prog } : {}) },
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

export function ecKeyPair(curve: OpenSslCurve): PkiKeyPair {
  return PkiKeyPair.generate('ecdsa', undefined, undefined, curve.engine ?? undefined);
}

export function runEc(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(EC_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const encoding = unimplementedEncoding(line, 'conv_form', 'param_enc');
  if (encoding !== null) return notImplemented(encoding);
  if (line.has('no_public')) return notImplemented('ec -no_public');
  const cipher = chosenCipher(host, line, true);
  if (cipher.ok === false) return cipher.result;
  const publicInput = line.has('pubin');
  const noout = line.has('noout');
  const publicOutput = line.has('pubout') || publicInput;
  const isPrivate = (line.has('text') && !publicInput) || (!publicOutput && !noout && !line.has('param_out'));
  const pass = passPhrases(host, line.value('passin'), line.value('passout'), 'Error getting passwords');
  if (pass.ok === false) return pass.result;
  const messages = ['read EC key'];
  const key = loadKey(host, line, pass.input, 'private key', 'public key');
  if ('error' in key) return fail([...messages, key.error, 'unable to load Key'].join('\n'));

  let content = '';
  if (line.has('text')) content += lines(key.privateKey === null ? publicKeyText(key.publicKey) : privateKeyText(key.privateKey));
  if (line.has('check')) messages.push(key.privateKey === null || privateKeyIsConsistent(key.privateKey) ? 'EC Key valid.' : 'EC Key Invalid!');
  const asDer = line.wantsDer();
  if (!noout) {
    messages.push('writing EC key');
    if (line.has('param_out')) content += curveParameters(curveOfEngine(materialToEcPublic(key.publicKey.material)!.curve).oid, asDer);
    else if (publicOutput || key.privateKey === null) content += publicContent(key.publicKey, asDer);
    else {
      if (cipher.cipher !== null && pass.output === null) return fail([...messages, NO_OUTPUT_PASS_PHRASE].join('\n'));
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

function loadedCurveParameters(host: OpenSslHost, line: CommandLine): Loaded<OpenSslCurve> {
  const path = line.value('in');
  const errno = path === undefined || path === '-' ? null : host.readErrno(path);
  if (errno !== null) return refused(withErrors(host, `Could not open file or uri for loading params of EC parameters from ${path}`, storeOpenFailed(path!, errno)));
  const parameters = keyParametersFrom((path === undefined || path === '-' ? host.stdin() : host.readFile(path)) ?? '', line.wantsDer('inform'));
  if (parameters === null) return refused(`Could not read params of EC parameters from ${path ?? '<stdin>'}`);
  return parameters.kind === 'EC' ? loaded(parameters.curve) : refused(`Unable to load EC parameters from ${path ?? '<stdin>'} (unexpected parameters type)`);
}

export function runEcparam(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(ECPARAM_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  if (line.has('list_curves')) return finishWith(host, { path: line.value('out'), mode: 'text' }, curveListing());
  const encoding = unimplementedEncoding(line, 'conv_form', 'param_enc');
  if (encoding !== null) return notImplemented(encoding);
  const name = line.value('name');
  const messages = name === 'secp256r1' ? ['using curve name prime256v1 instead of secp256r1']
    : name === 'secp192r1' ? ['using curve name prime192v1 instead of secp192r1'] : [];
  const loadedCurve = name === undefined ? loadedCurveParameters(host, line) : null;
  if (loadedCurve?.ok === false) return fail(loadedCurve.error);
  const curve = loadedCurve === null ? openSslCurve(name!) : loadedCurve.value;
  if (curve === null) return fail(withErrors(host, [...messages, 'unable to generate key'].join('\n'), [INVALID_CURVE]));
  const generating = line.has('genkey');
  if (generating && curve.engine === null) return notImplemented(`ecparam -name ${curve.name} -genkey`);
  let content = '';
  if (line.has('text')) content += curveParametersText(curve);
  if (line.has('check') || line.has('check_named')) messages.push('checking elliptic curve parameters: ok');
  const asDer = line.wantsDer();
  if (!line.has('noout') && !(asDer && generating)) content += curveParameters(curve.oid, asDer);
  if (generating) {
    content += keyContent(host, ecKeyPair(curve).privateKey, { cipher: null, passPhrase: null, traditional: true, der: asDer });
  }
  return finishWith(
    host, { path: line.value('out'), mode: asDer ? 'binary' : 'text', ...(generating ? { ownerOnly: line.prog } : {}) },
    content, messages.join('\n'),
  );
}

export const PKCS8_TABLE: OptionTable = {
  prog: 'pkcs8',
  entries: [
    section('General'), HELP_OPTION, ENGINE_OPTION,
    option('v1', 's', 'Use PKCS#5 v1.5 and cipher'),
    option('v2', 's', 'Use PKCS#5 v2.0 and cipher'),
    option('v2prf', 's', 'Set the PRF algorithm to use with PKCS#5 v2.0'),
    section('Input'),
    option('in', '<', 'Input file'),
    option('inform', 'F', 'Input format (DER or PEM)'),
    option('passin', 's', 'Input file pass phrase source'),
    option('nocrypt', '-', 'Use or expect unencrypted private key'),
    section('Output'),
    option('out', '>', 'Output file'),
    option('outform', 'F', 'Output format (DER or PEM)'),
    option('topk8', '-', 'Output PKCS8 file'),
    option('passout', 's', 'Output file pass phrase source'),
    option('traditional', '-', 'use traditional format private key'),
    option('iter', 'p', 'Specify the iteration count'),
    option('noiter', '-', 'Use 1 as iteration count'),
    section('Scrypt'),
    option('scrypt', '-', 'Use scrypt algorithm'),
    option('scrypt_N', 's', 'Set scrypt N parameter'),
    option('scrypt_r', 's', 'Set scrypt r parameter'),
    option('scrypt_p', 's', 'Set scrypt p parameter'),
    ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
  ],
};

const PKCS8_UNIMPLEMENTED = ['v1', 'v2prf', 'iter', 'noiter', 'scrypt', 'scrypt_N', 'scrypt_r', 'scrypt_p'];

function decodePkcs8(host: OpenSslHost, text: string, line: CommandLine, passPhrase: string | null): PkiPrivateKey | OpenSslResult {
  const pem = privateKeyInput(text);
  if (line.has('nocrypt')) {
    const key = isDerText(text) || pem.includes('-----BEGIN PRIVATE KEY-----') ? pemToPrivateKey(pem) : null;
    return key ?? fail(withErrors(host, 'Error decrypting key', [noStartLine('PRIVATE KEY')]));
  }
  if (!isEncryptedPrivateKeyPem(pem)) return fail(withErrors(host, 'Error reading key', [noStartLine('ENCRYPTED PRIVATE KEY')]));
  if (passPhrase === null) return fail("Enter Password:\nCan't read Password");
  return pemToEncryptedPrivateKey(pem, passPhrase) ?? fail(withErrors(host, 'Error decrypting key', [BAD_DECRYPT, PKCS12_CIPHERFINAL]));
}

export function runPkcs8(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKCS8_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const unimplemented = line.lastOf(PKCS8_UNIMPLEMENTED);
  if (unimplemented !== undefined) return notImplemented(`pkcs8 -${unimplemented}`);
  const cipher = chosenCipher(host, line, true, line.value('v2') ?? null);
  if (cipher.ok === false) return cipher.result;
  const pass = passPhrases(host, line.value('passin'), line.value('passout'), 'Error getting passwords');
  if (pass.ok === false) return pass.result;
  const input = readInputText(host, line.value('in'));
  if (input.ok === false) return fail(input.error);
  const asDer = line.wantsDer();
  const target = { path: line.value('out'), mode: asDer ? 'binary' as const : 'text' as const, ownerOnly: line.prog };
  if (line.has('topk8')) {
    const key = loadPrivateKey(host, line.value('in'), pass.input, 'key');
    if (key.ok === false) return fail(key.error);
    if (line.has('nocrypt')) {
      return finishWith(host, target, keyContent(host, key.value, { cipher: null, passPhrase: null, traditional: false, der: asDer }));
    }
    if (pass.output === null) return fail('Enter Encryption Password:');
    const pem = writtenPrivateKey(host, key.value, { cipher: cipher.cipher ?? 'aes-256-cbc', passPhrase: pass.output, traditional: false });
    return finishWith(host, target, asDer ? derFromPem(pem) ?? '' : pem);
  }
  const key = decodePkcs8(host, input.value, line, pass.input);
  if ('exitCode' in key) return key;
  return finishWith(host, target, keyContent(host, key, { cipher: null, passPhrase: null, traditional: line.has('traditional') || asDer, der: asDer }));
}


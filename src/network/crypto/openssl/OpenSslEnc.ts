import { bytesToFileText, bytesToHex, concatBytes, fileTextToBytes, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { ModeLengthError, pkcs7Unpad } from '@/crypto/cipher/blockModes';
import { SHA256, type HashAlgorithm } from '@/crypto/hash';
import { evpBytesToKey, pbkdf2 } from '@/crypto/kdf';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { decodeBase64Filter, encodeBase64Filter } from './Base64Filter';
import { CommandSession, resultOf } from './CommandSession';
import {
  AEAD_CIPHER_NAMES, CipherWriteError, cipherFetchFailure, listedCipherNames, opensslCipherNamed, XTS_CIPHER_NAMES, type OpenSslCipher,
} from './OpenSslCiphers';
import { findDigest } from './OpenSslDigests';
import { BAD_DECRYPT, fetchUnsupported, UI_INTERRUPTED, withErrors, WRONG_FINAL_BLOCK_LENGTH, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText } from './OpenSslIo';
import { passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import {
  HELP_OPTION, numberError, option, parseCommandLine, parseLong, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type CommandLine, type OptionTable,
} from './OpenSslOptions';

export const ENC_OPTIONS: OptionTable = {
  prog: 'enc',
  entries: [
    section('General'), HELP_OPTION, option('list', '-', 'List ciphers'), option('ciphers', '-', 'Alias for -list'), option('e', '-', 'Encrypt'),
    option('d', '-', 'Decrypt'), option('p', '-', 'Print the iv/key'), option('P', '-', 'Print the iv/key and exit'),
    option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Input'), option('in', '<', 'Input file'), option('k', 's', 'Passphrase'), option('kfile', '<', 'Read passphrase from file'),
    section('Output'), option('out', '>', 'Output file'), option('pass', 's', 'Passphrase source'), option('v', '-', 'Verbose output'),
    option('a', '-', 'Base64 encode/decode, depending on encryption flag'), option('base64', '-', 'Same as option -a'),
    option('A', '-', 'Used with -[base64|a] to specify base64 buffer as a single line'),
    section('Encryption'), option('nopad', '-', 'Disable standard block padding'), option('salt', '-', 'Use salt in the KDF (default)'),
    option('nosalt', '-', 'Do not use salt in the KDF'), option('debug', '-', 'Print debug info'), option('bufsize', 's', 'Buffer size'),
    option('K', 's', 'Raw key, in hex'), option('S', 's', 'Salt, in hex'), option('iv', 's', 'IV in hex'),
    option('md', 's', 'Use specified digest to create a key from the passphrase'),
    option('iter', 'p', 'Specify the iteration count and force use of PBKDF2'), option('pbkdf2', '-', 'Use password-based key derivation function 2'),
    option('none', '-', "Don't encrypt"), option('', '-', 'Any supported cipher'), ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
  ],
};

const MAGIC = utf8ToBytes('Salted__');
const SALT_LENGTH = 8;
const DEFAULT_ITERATIONS = 10000;
const DEFAULT_BUFFER = 8192;
const SMALLEST_BASE64_BUFFER = 80;
const COUNTER_WIDTH = 8;
const LIST_COLUMNS = 3;
const LIST_WIDTH = 25;

const DEPRECATED_DERIVATION = ['*** WARNING : deprecated key derivation used.', 'Using -iter or -pbkdf2 would be better.'];

interface Secrets { key: Uint8Array; iv: Uint8Array }

function cipherListing(): string {
  const names = listedCipherNames();
  let text = 'Supported ciphers:\n';
  names.forEach((name, index) => { text += `-${padToWidth(name, LIST_WIDTH)}${(index + 1) % LIST_COLUMNS === 0 ? '\n' : ' '}`; });
  return `${text}\n`;
}

class SymmetricCipherCommand extends CommandSession {
  private readonly encrypting: boolean;

  private readonly base64: boolean;

  private stdinText: string | null;

  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine, private readonly command: string) {
    super();
    this.encrypting = line.lastOf(['e', 'd']) !== 'd';
    this.base64 = command === 'base64' || line.has('a') || line.has('base64');
    this.stdinText = host.stdin();
  }

  run(): OpenSslResult {
    const { line, host } = this;
    if (line.lastOf(['list', 'ciphers']) !== undefined) return { output: cipherListing(), stderr: '', exitCode: 0 };
    const bufferSize = this.bufferSize();
    let password = this.passwordOption();
    if (line.rest.length > 0) this.usage();
    const cipher = this.cipher();
    const digest = this.digest();
    if (line.has('v')) this.say(`bufsize=${this.base64 && bufferSize < SMALLEST_BASE64_BUFFER ? SMALLEST_BASE64_BUFFER : bufferSize}`);
    const path = line.value('in');
    const fromFile = path === undefined || path === '-' ? null : this.obtained(readInputText(host, path, 'binary'));
    password ??= this.passPhrase();
    if (password === null && cipher !== null && !line.has('K')) password = this.askedPassword(cipher);
    const target = { path: line.value('out'), mode: 'binary' as const };
    const unwritable = outputRefusal(host, target);
    if (unwritable !== null) this.refuse(unwritable);
    const input = fileTextToBytes(fromFile ?? this.stdinText ?? '');
    const finish = (content: string, failed = false): OpenSslResult => finishWith(host, target, content, this.messages.join('\n'), failed ? 1 : 0);
    const armoured = (data: Uint8Array): string => (this.encrypting && this.base64 ? encodeBase64Filter(data, line.has('A')) : bytesToFileText(data));
    const readable = !this.encrypting && this.base64 ? decodeBase64Filter(input, line.has('A')) : input;
    if (cipher === null) return this.counted(finish, input, armoured(readable));

    const { secrets, header, body, salt } = this.secretsFor(cipher, digest, password, readable);
    if (cipher.provider === 'legacy' && !this.legacyProviderLoaded()) {
      this.say(withErrors(host, `Error setting cipher ${cipher.label}`, [cipherFetchFailure(cipher)]));
      return finish(header.length === 0 ? '' : armoured(header), true);
    }
    const trace = this.printedSecrets(cipher, secrets, salt);
    if (line.has('P')) return { output: trace, stderr: this.messages.join('\n'), exitCode: 0 };
    const { data, error } = this.transformed(cipher, secrets, body);
    const content = armoured(concatBytes([header, data]));
    if (error !== null) this.say(withErrors(host, error.summary, error.queue));
    const result = error === null ? this.counted(finish, input, content) : finish(content, true);
    return { ...result, output: `${trace}${result.output}` };
  }

  private usage(...messages: readonly string[]): never {
    return this.refuse(...messages, `${this.command}: Use -help for summary.`);
  }

  private bufferSize(): number {
    const given = this.line.value('bufsize');
    if (given === undefined) return DEFAULT_BUFFER;
    const kilobytes = given.length > 1 && given.endsWith('k');
    const digits = kilobytes ? given.slice(0, -1) : given;
    const size = parseLong(digits);
    if (size === null) return this.usage(numberError(this.command, digits));
    return size < 0 ? this.usage() : kilobytes ? size * 1024 : size;
  }

  private passwordOption(): string | null {
    const last = this.line.lastOf(['k', 'kfile']);
    if (last === 'k') return this.line.value('k') ?? '';
    if (last === undefined) return null;
    const path = this.line.value('kfile') as string;
    const read = readInputText(this.host, path, 'text');
    if (read.ok === false) return this.usage(read.error);
    if (read.value === '') return this.usage(`${this.command} Can't read key from ${path}`);
    const [first] = read.value.split('\n');
    const password = first.replace(/\r+$/, '');
    return password.length === 0 ? this.usage(`${this.command}: zero length password`) : password;
  }

  private passPhrase(): string | null {
    const source = this.line.value('pass');
    if (source === undefined) return null;
    const read = passPhraseSource(this.host, source);
    if (read.ok === false) return this.refuse(passPhraseFailure(this.host, source, 'Error getting password', read.error));
    if (source === 'stdin') this.nextLine();
    return read.value;
  }

  private cipher(): OpenSslCipher | null {
    const name = this.line.unknown ?? (this.command === 'enc' || this.command === 'base64' ? null : this.command);
    if (name === null || (this.line.has('none') && this.line.lastOf(['none', '']) === 'none')) return null;
    const cipher = opensslCipherNamed(name);
    if (cipher !== undefined) return cipher;
    if (XTS_CIPHER_NAMES.has(name.toLowerCase())) return this.usage(`${this.command} XTS ciphers not supported`);
    if (AEAD_CIPHER_NAMES.has(name.toLowerCase())) return this.usage(`${this.command}: AEAD ciphers not supported`);
    return this.usageThenQueue(`${this.command}: Unknown cipher: ${name}`, name);
  }

  private digest(): HashAlgorithm {
    const name = this.line.value('md');
    if (name === undefined) return SHA256;
    const digest = findDigest(name);
    return digest === null ? this.usageThenQueue(`${this.command}: Unknown option or message digest: ${name}`, name) : digest.hash;
  }

  private usageThenQueue(message: string, algorithm: string): never {
    return this.refuse(message, withErrors(this.host, `${this.command}: Use -help for summary.`, [fetchUnsupported(`${algorithm} : 0`, '<null>')]));
  }

  private nextLine(): string | null {
    if (this.stdinText === null || this.stdinText === '') return null;
    const end = this.stdinText.indexOf('\n');
    const read = end < 0 ? this.stdinText : this.stdinText.slice(0, end);
    this.stdinText = end < 0 ? '' : this.stdinText.slice(end + 1);
    return end < 0 ? null : read;
  }

  private askedPassword(cipher: OpenSslCipher): string {
    const prompt = `enter ${cipher.label} ${this.encrypting ? 'encryption' : 'decryption'} password:`;
    const unread = (...before: readonly string[]): never => this.refuse(...before, withErrors(this.host, 'bad password read', [UI_INTERRUPTED]));
    this.say(prompt);
    const password = this.nextLine();
    if (password === null) return unread();
    if (this.encrypting) {
      this.say(`Verifying - ${prompt}`);
      const repeated = this.nextLine();
      if (repeated !== password) return unread(...(repeated === null ? [] : ['Verify failure']));
    }
    return password === '' ? this.refuse() : password;
  }

  private hexadecimal(text: string, size: number, refusal: string): Uint8Array {
    const wanted = size * 2;
    if (text.length > wanted) this.say('hex string is too long, ignoring excess');
    else if (text.length < wanted) this.say('hex string is too short, padding with zero bytes to length');
    const digits = text.slice(0, wanted);
    return /^[0-9a-fA-F]*$/.test(digits) ? hexToBytes(digits.padEnd(wanted, '0')) : this.refuse('non-hex digit', refusal);
  }

  private secretsFor(cipher: OpenSslCipher, digest: HashAlgorithm, password: string | null, input: Uint8Array): {
    readonly secrets: Secrets; readonly header: Uint8Array; readonly body: Uint8Array; readonly salt: Uint8Array;
  } {
    const { line } = this;
    const secrets: Secrets = { key: new Uint8Array(cipher.keyLen), iv: new Uint8Array(cipher.ivLen) };
    let header = new Uint8Array(0);
    let body = input;
    let salt = new Uint8Array(SALT_LENGTH);
    if (password !== null) {
      const unsalted = line.lastOf(['salt', 'nosalt']) === 'nosalt';
      const given = line.value('S');
      if (!unsalted && given !== undefined) salt = Uint8Array.from(this.hexadecimal(given, SALT_LENGTH, 'invalid hex salt value'));
      else if (!unsalted && this.encrypting) {
        salt = Uint8Array.from(this.host.randomBytes(SALT_LENGTH));
        if (!line.has('P')) header = Uint8Array.from(concatBytes([MAGIC, salt]));
      } else if (!unsalted) {
        if (input.length < MAGIC.length) this.refuse('error reading input file');
        if (!MAGIC.every((byte, index) => byte === input[index])) this.refuse('bad magic number');
        if (input.length < MAGIC.length + SALT_LENGTH) this.refuse('error reading input file');
        salt = input.slice(MAGIC.length, MAGIC.length + SALT_LENGTH);
        body = input.slice(MAGIC.length + SALT_LENGTH);
      }
      Object.assign(secrets, this.derived(cipher, digest, password, unsalted ? new Uint8Array(0) : salt));
    }
    const iv = line.value('iv');
    if (iv !== undefined) {
      if (cipher.ivLen === 0) this.say('warning: iv not used by this cipher');
      else secrets.iv = this.hexadecimal(iv, cipher.ivLen, 'invalid hex iv value');
    } else if (password === null && cipher.ivLen !== 0) this.refuse('iv undefined');
    const key = line.value('K');
    if (key !== undefined) secrets.key = this.hexadecimal(key, cipher.keyLen, 'invalid hex key value');
    return { secrets, header, body, salt };
  }

  private derived(cipher: OpenSslCipher, digest: HashAlgorithm, password: string, salt: Uint8Array): Secrets {
    const { line } = this;
    const total = cipher.keyLen + cipher.ivLen;
    let material: Uint8Array;
    if (line.has('pbkdf2') || line.has('iter')) {
      material = pbkdf2(digest, utf8ToBytes(password), salt, parseLong(line.value('iter') ?? '') ?? DEFAULT_ITERATIONS, total);
    } else {
      this.say(...DEPRECATED_DERIVATION);
      material = evpBytesToKey(utf8ToBytes(password), salt, total, digest);
    }
    return { key: material.slice(0, cipher.keyLen), iv: material.slice(cipher.keyLen, total) };
  }

  private legacyProviderLoaded(): boolean {
    return this.line.values('provider').includes('legacy');
  }

  private printedSecrets(cipher: OpenSslCipher, { key, iv }: Secrets, salt: Uint8Array): string {
    if (!this.line.has('p') && !this.line.has('P')) return '';
    const shown = (name: string, bytes: Uint8Array): string => `${name}=${bytesToHex(bytes).toUpperCase()}\n`;
    const unsalted = this.line.lastOf(['salt', 'nosalt']) === 'nosalt';
    return `${unsalted ? '' : shown('salt', salt)}${shown('key', key)}${cipher.ivLen === 0 ? '' : shown('iv ', iv)}`;
  }

  private transformed(cipher: OpenSslCipher, { key, iv }: Secrets, body: Uint8Array): {
    readonly data: Uint8Array; readonly error: { readonly summary: string; readonly queue: readonly QueuedError[] } | null;
  } {
    const block = cipher.paddedBlock;
    const padding = !this.line.has('nopad');
    const failure = (data: Uint8Array, queue: readonly QueuedError[], summary = 'bad decrypt') => ({ data, error: { summary, queue } });
    try {
      if (block === undefined) return { data: this.encrypting ? cipher.seal(key, iv, body) : cipher.open(key, iv, body), error: null };
      if (this.encrypting && padding) return { data: cipher.seal(key, iv, body, true), error: null };
      const whole = body.subarray(0, body.length - (body.length % block));
      const data = this.encrypting ? cipher.seal(key, iv, whole, false) : cipher.open(key, iv, whole, false);
      if (body.length !== whole.length || (padding && body.length === 0)) return failure(data, [WRONG_FINAL_BLOCK_LENGTH]);
      if (!padding) return { data, error: null };
      try { return { data: pkcs7Unpad(data, block), error: null }; } catch { return failure(data.subarray(0, data.length - block), [BAD_DECRYPT]); }
    } catch (error) {
      if (error instanceof CipherWriteError) return failure(new Uint8Array(0), error.errors, error.message);
      if (error instanceof ModeLengthError) return failure(new Uint8Array(0), [WRONG_FINAL_BLOCK_LENGTH]);
      throw error;
    }
  }

  private counted(finish: (content: string) => OpenSslResult, input: Uint8Array, content: string): OpenSslResult {
    if (this.line.has('v')) {
      this.say(`bytes read   : ${String(input.length).padStart(COUNTER_WIDTH)}`, `bytes written: ${String(fileTextToBytes(content).length).padStart(COUNTER_WIDTH)}`);
    }
    return finish(content);
  }
}

export function runEnc(host: OpenSslHost, argv: readonly string[], command = 'enc'): OpenSslResult {
  const parsed = parseCommandLine({ ...ENC_OPTIONS, prog: command }, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new SymmetricCipherCommand(host, parsed.line, command).run());
}

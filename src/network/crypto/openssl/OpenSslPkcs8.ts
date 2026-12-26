import { bytesToFileText } from '@/crypto/encoding';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import { encryptPrivateKeyPkcs8 } from '@/network/pki/der/EncryptedKeyDer';
import { DEFAULT_PBE_ITERATIONS, isPasswordScheme, pseudoRandomFunctionNamed, type KeyDerivationChoice } from '@/network/pki/der/PasswordEncryption';
import { armourDer, isDerText, isEncryptedPrivateKeyPem, pemToEncryptedPrivateKey } from '@/network/pki/pem';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { CommandSession, resultOf } from './CommandSession';
import { cipherIdentifier, contentCipherNamed, providerRefusal } from './ContentEncryption';
import { asn1LibraryError } from './Asn1Dump';
import { KEY_ENCRYPTION_ERRORS, keyDecryptionRefusal, schemeErrors } from './KeyEncryptionRefusals';
import { LIBRARY, namedError } from './namedErrors';
import { AEAD_CIPHER_NAMES, XTS_CIPHER_NAMES } from './OpenSslCiphers';
import { BAD_DECRYPT, noStartLine, PKCS12_CIPHERFINAL, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText, type OutputTarget } from './OpenSslIo';
import { ENGINE_OPTION, keyContent, passPhrases } from './OpenSslKeyCommands';
import { loadPrivateKey, pemToPrivateKey, privateKeyInput } from './OpenSslKeys';
import { HELP_OPTION, numberError, option, parseCommandLine, parseLong, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type CommandLine, type OptionTable } from './OpenSslOptions';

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


const DEFAULT_CIPHER = 'aes-256-cbc';
const SCRYPT_MEMORY = 32 * 1024 * 1024;
const SCRYPT_PRODUCT_LIMIT = 2 ** 30 - 1;

const MEMORY_EXCEEDED = namedError(LIBRARY.evp, 'memory limit exceeded', 'scrypt_alg', '../providers/implementations/kdfs/scrypt.c', 482);
const INVALID_SCRYPT = asn1LibraryError(227, 'PKCS5_pbe2_set_scrypt', 'invalid scrypt parameters', 'p5_scrypt.c', 59);
const NO_IDENTIFIER = asn1LibraryError(108, 'PKCS5_pbe2_set_iv_ex', 'cipher has no object identifier', 'p5_pbev2.c', 55);
const UNSUPPORTED_PRF = namedError(LIBRARY.evp, 'unsupported prf', 'PKCS5_v2_PBKDF2_keyivgen_ex', '../crypto/evp/p5_crpt2.c', 230);

interface Encryption { readonly scheme: string; readonly derivation?: KeyDerivationChoice }

type ScryptCosts = Extract<KeyDerivationChoice, { readonly kind: 'scrypt' }>;

function scryptProblems({ cost, blockSize, parallelism }: ScryptCosts): readonly QueuedError[] | null {
  if (cost < 2 || !Number.isInteger(Math.log2(cost))) return [INVALID_SCRYPT];
  if (parallelism > SCRYPT_PRODUCT_LIMIT / blockSize) return [{ ...MEMORY_EXCEEDED, line: 427 }, INVALID_SCRYPT];
  const blocks = parallelism * 128 * blockSize;
  return blocks + 32 * blockSize * (cost + 2) * 4 > SCRYPT_MEMORY ? [MEMORY_EXCEEDED, INVALID_SCRYPT] : null;
}

class Pkcs8Command extends CommandSession {
  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) { super(); }

  run(): OpenSslResult {
    const { line, host } = this;
    const scrypt = this.scryptCosts();
    const named = this.namedAlgorithms();
    if (line.rest.length > 0) return line.usageError();
    const chosen = line.value('v2');
    const cipher = chosen === undefined ? null : this.cipher(chosen);
    const pass = passPhrases(host, line.value('passin'), line.value('passout'), 'Error getting passwords');
    if (pass.ok === false) return pass.result;
    const input = this.obtained(readInputText(host, line.value('in')));
    const asDer = line.wantsDer();
    const target: OutputTarget = { path: line.value('out'), mode: asDer ? 'binary' : 'text', ownerOnly: line.prog };
    const refusal = outputRefusal(host, target);
    if (refusal !== null) this.refuse(refusal);
    if (!line.has('topk8')) {
      const traditional = line.has('traditional') || asDer;
      return finishWith(host, target, keyContent(host, this.decoded(input, pass.input), { cipher: null, passPhrase: null, traditional, der: asDer }));
    }
    const key = this.obtained(loadPrivateKey(host, line.value('in'), pass.input, 'key'));
    if (line.has('nocrypt')) return finishWith(host, target, keyContent(host, key, { cipher: null, passPhrase: null, traditional: false, der: asDer }));
    const encryption = this.encryption(cipher, named, scrypt);
    if (pass.output === null) return this.refuse('Enter Encryption Password:');
    this.refuseUnusable(encryption, named);
    const bytes = encryptPrivateKeyPkcs8(key, pass.output, (length) => host.randomBytes(length), this.iterations(), encryption.scheme, encryption.derivation);
    const text = bytesToFileText(bytes);
    return finishWith(host, target, asDer ? text : armourDer(text, 'ENCRYPTED PRIVATE KEY'));
  }

  private usage(...messages: readonly string[]): never {
    return this.refuse(...messages, 'pkcs8: Use -help for summary.');
  }

  private failed(summary: string, errors: readonly QueuedError[]): never {
    return this.refuse(withErrors(this.host, summary, errors));
  }

  private iterations(): number {
    const { line } = this;
    if (line.lastOf(['iter', 'noiter']) === undefined) return DEFAULT_PBE_ITERATIONS;
    return line.lastOf(['iter', 'noiter']) === 'noiter' ? 1 : Number(line.value('iter'));
  }

  private scryptCosts(): ScryptCosts | null {
    const costs = { scrypt_N: 0, scrypt_r: 0, scrypt_p: 0 };
    for (const [name, value] of this.line.inOrder()) {
      if (name === 'scrypt') Object.assign(costs, { scrypt_N: 16384, scrypt_r: 8, scrypt_p: 1 });
      else if (name in costs) {
        const number = parseLong(value);
        if (number === null) this.usage(numberError('pkcs8', value));
        if (number! <= 0) this.usage();
        costs[name as keyof typeof costs] = number!;
      }
    }
    const { scrypt_N: cost, scrypt_r: blockSize, scrypt_p: parallelism } = costs;
    return cost * blockSize * parallelism === 0 ? null : { kind: 'scrypt', cost, blockSize, parallelism };
  }

  private namedAlgorithms(): { readonly scheme: string | null; readonly prf: string | null; readonly cipherImplied: boolean } {
    let scheme: string | null = null;
    let prf: string | null = null;
    let cipherImplied = false;
    for (const [name, value] of this.line.inOrder()) {
      if (name === 'v1') {
        if (objectByText(value) === undefined) this.usage(`pkcs8: Unknown PBE algorithm ${value}`);
        [scheme, prf] = [value, null];
      } else if (name === 'v2prf') {
        prf = pseudoRandomFunctionNamed(value) ?? this.usage(`pkcs8: Unknown PRF algorithm ${value}`);
        [scheme, cipherImplied] = [null, true];
      } else if (name === 'scrypt') cipherImplied = true;
    }
    return { scheme, prf, cipherImplied };
  }

  private cipher(name: string): string {
    const lowered = name.toLowerCase();
    if (XTS_CIPHER_NAMES.has(lowered)) return this.usage('pkcs8 XTS ciphers not supported');
    if (AEAD_CIPHER_NAMES.has(lowered)) return this.usage('pkcs8: AEAD ciphers not supported');
    return contentCipherNamed(name)?.name ?? this.usage(`pkcs8: Unknown cipher: ${name}`);
  }

  private encryption(cipher: string | null, { scheme, prf, cipherImplied }: ReturnType<Pkcs8Command['namedAlgorithms']>, scrypt: ScryptCosts | null): Encryption {
    if (scheme !== null && cipher === null && !cipherImplied) return { scheme };
    const chosen = cipher ?? DEFAULT_CIPHER;
    const content = contentCipherNamed(chosen)!;
    const refusals = scrypt === null ? null : scryptProblems(scrypt);
    if (refusals !== null) this.failed('Error setting PBE algorithm', refusals);
    if (cipherIdentifier(content) === null) this.failed('Error setting PBE algorithm', [NO_IDENTIFIER]);
    const missing = providerRefusal(content);
    if (missing !== null) this.failed('Error setting PBE algorithm', [missing]);
    return { scheme: chosen, derivation: scrypt ?? (prf === null ? undefined : { kind: 'pbkdf2', prf }) };
  }

  private refuseUnusable({ scheme, derivation }: Encryption, named: { readonly scheme: string | null }): void {
    if (named.scheme === scheme) {
      const errors = isPasswordScheme(scheme) ? schemeErrors(scheme) : schemeErrors(scheme) ?? [];
      if (errors !== null) this.failed('Error encrypting key', [...errors, ...KEY_ENCRYPTION_ERRORS]);
    } else if (named.scheme !== null && derivation === undefined) this.failed('Error encrypting key', [UNSUPPORTED_PRF, ...KEY_ENCRYPTION_ERRORS]);
  }

  private decoded(text: string, passPhrase: string | null): PkiPrivateKey {
    const pem = privateKeyInput(text);
    if (this.line.has('nocrypt')) {
      const key = isDerText(text) || pem.includes('-----BEGIN PRIVATE KEY-----') ? pemToPrivateKey(pem) : null;
      return key ?? this.failed('Error decrypting key', [noStartLine('PRIVATE KEY')]);
    }
    if (!isEncryptedPrivateKeyPem(pem)) return this.failed('Error reading key', [noStartLine('ENCRYPTED PRIVATE KEY')]);
    if (passPhrase === null) return this.refuse('Enter Password:', "Can't read Password");
    const missing = keyDecryptionRefusal(pem);
    if (missing !== null) return this.failed('Error decrypting key', [missing]);
    return pemToEncryptedPrivateKey(pem, passPhrase) ?? this.failed('Error decrypting key', [BAD_DECRYPT, PKCS12_CIPHERFINAL]);
  }
}

export function runPkcs8(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKCS8_TABLE, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new Pkcs8Command(host, parsed.line).run());
}

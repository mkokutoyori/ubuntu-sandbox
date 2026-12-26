import { materialToDsaPublic, type DsaDomain } from '@/crypto/dsa';
import { bitLength, type PrimeGenerationEvent } from '@/crypto/numbers/primes';
import { PkiKeyPair } from '@/network/pki/PkiKeyPair';
import { CommandSession, resultOf } from './CommandSession';
import { KeyGeneration } from './KeyGeneration';
import { keyParametersContent, keyParametersText, loadKeyParameters, type KeyParameters } from './KeyParameters';
import { privateKeyText, publicKeyText } from './KeyText';
import { LIBRARY, namedError } from './namedErrors';
import { printErrors } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, type OutputTarget } from './OpenSslIo';
import { chosenCipher, keyContent, loadKey, NO_OUTPUT_PASS_PHRASE, notImplemented, passPhrases, PROGRESS_MARKS, publicContent } from './OpenSslKeyCommands';
import { numberError, parseCommandLine, parseLong, type CommandLine } from './OpenSslOptions';
import { DSA_OPTIONS, DSAPARAM_OPTIONS, GENDSA_OPTIONS } from './UtilityOptionTables';

const RECOMMENDED_MODULUS_BITS = 10000;
const BLOB_SUBPRIME_BITS = 160;

const NOT_BLOB_SIZES = namedError(LIBRARY.pem, 'unsupported key components', 'check_bitlen_dsa', '../crypto/pem/pvkfmt.c', 709);
const NO_CONTEXT = namedError(LIBRARY.evp, 'unsupported algorithm', 'int_ctx_new', '../crypto/evp/pmeth_lib.c', 317);

const oversizeWarning = (bits: number): readonly string[] => (bits <= RECOMMENDED_MODULUS_BITS ? [] : [
  `Warning: It is not recommended to use more than ${RECOMMENDED_MODULUS_BITS} bit for DSA keys.`,
  `         Your key size is ${bits}! Larger key size may behave not as expected.`,
]);

abstract class DsaCommand extends CommandSession {
  constructor(protected readonly host: OpenSslHost, protected readonly line: CommandLine) { super(); }

  protected readonly random = (length: number): Uint8Array => this.host.randomBytes(length);

  protected usage(...messages: readonly string[]): never {
    return this.refuse(...messages, `${this.line.prog}: Use -help for summary.`);
  }

  protected opened(isPrivate: boolean, asDer: boolean): OutputTarget {
    const target: OutputTarget = { path: this.line.value('out'), mode: asDer ? 'binary' : 'text', ...(isPrivate ? { ownerOnly: this.line.prog } : {}) };
    const refusal = outputRefusal(this.host, target);
    if (refusal !== null) this.refuse(refusal);
    return target;
  }

  protected finished(target: OutputTarget, content: string): OpenSslResult {
    return finishWith(this.host, target, content, this.messages.join('\n'));
  }
}

class DsaParameterCommand extends DsaCommand {
  run(): OpenSslResult {
    const { line } = this;
    const bits = this.requestedBits();
    const generating = line.has('genkey');
    const asDer = line.wantsDer();
    const target = this.opened(generating, asDer);
    const parameters: KeyParameters = bits > 0 ? this.generated(bits) : this.obtained(loadKeyParameters(this.host, line.value('in'), 'DSA', line.wantsDer('inform')));
    let content = line.has('text') ? keyParametersText(parameters) : '';
    if (!line.has('noout') && !(asDer && generating)) content += keyParametersContent(parameters, asDer);
    if (generating) {
      if (line.has('verbose')) this.say(`Generating DSA key${bits > 0 ? ` with ${bits} bits` : ''}`);
      const pair = PkiKeyPair.ofDsaDomain((parameters as Extract<KeyParameters, { readonly kind: 'DSA' }>).domain, this.random);
      content += keyContent(this.host, pair.privateKey, { cipher: null, passPhrase: null, traditional: asDer, der: asDer });
    }
    return this.finished(target, content);
  }

  private requestedBits(): number {
    const { rest } = this.line;
    if (rest.length > 1) return this.usage();
    if (rest.length === 0) return 0;
    const bits = parseLong(rest[0]);
    return bits === null ? this.usage(numberError('dsaparam', rest[0])) : bits < 0 ? this.usage() : bits;
  }

  private generated(bits: number): KeyParameters {
    const verbose = this.line.has('verbose');
    this.say(...oversizeWarning(bits));
    if (verbose) this.say(`Generating DSA parameters, ${bits} bit long prime`, 'This could take some time');
    let trace = '';
    const generation = KeyGeneration.named('DSA', true) as KeyGeneration;
    generation.useSize(bits);
    const made = generation.parameters(this.random, (event: PrimeGenerationEvent) => { trace += PROGRESS_MARKS[event]; });
    if (made === null || !('kind' in made) || made.kind !== 'DSA') return this.refuse('dsaparam: Generating DSA key parameters failed');
    if (verbose) this.say(trace.replace(/\n$/, ''));
    return made;
  }
}

class GenerateDsaKeyCommand extends DsaCommand {
  run(): OpenSslResult {
    const { line, host } = this;
    if (line.rest.length !== 1) return this.usage();
    const cipher = chosenCipher(host, line, false);
    if (cipher.ok === false) return cipher.result;
    const pass = passPhrases(host, undefined, line.value('passout'), 'Error getting password');
    if (pass.ok === false) return pass.result;
    const read = loadKeyParameters(host, line.rest[0], 'DSA');
    if (read.ok === false) return this.refuse(read.error, 'unable to create PKEY context', printErrors(host, [NO_CONTEXT]));
    const { domain }: { readonly domain: DsaDomain } = read.value;
    const target = this.opened(true, false);
    const bits = bitLength(domain.p);
    this.say(...oversizeWarning(bits), ...(line.has('verbose') ? [`Generating DSA key with ${bits} bits`] : []));
    if (cipher.cipher !== null && pass.output === null) return this.refuse(NO_OUTPUT_PASS_PHRASE);
    const pair = PkiKeyPair.ofDsaDomain(domain, this.random);
    return this.finished(target, keyContent(host, pair.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: false, der: false }));
  }
}

class DsaKeyCommand extends DsaCommand {
  run(): OpenSslResult {
    const { line, host } = this;
    if (line.rest.length > 0) return { ...line.usageError(), exitCode: 0 };
    const cipher = chosenCipher(host, line, false);
    if (cipher.ok === false) return cipher.result;
    const [publicInput, noout] = [line.has('pubin'), line.has('noout')];
    const publicOutput = publicInput || line.has('pubout');
    const pass = passPhrases(host, line.value('passin'), line.value('passout'), 'Error getting passwords');
    if (pass.ok === false) return pass.result;
    this.say('read DSA key');
    const key = loadKey(host, line, pass.input, 'private key', 'public key');
    if ('error' in key) return this.refuse(key.error, 'unable to load Key');
    const discrete = materialToDsaPublic(key.publicKey.material);
    if (discrete === null) return this.refuse('Not a DSA key');
    const asDer = line.wantsDer();
    const target = this.opened(!publicOutput || (line.has('text') && !publicInput), asDer && !noout);
    let content = '';
    if (line.has('text')) content += (key.privateKey === null ? publicKeyText(key.publicKey) : privateKeyText(key.privateKey)).map((row) => `${row}\n`).join('');
    if (line.has('modulus')) content += `Public Key=${discrete.y.toString(16).toUpperCase()}\n`;
    if (noout) return this.finished(target, content);
    this.say('writing DSA key');
    this.refuseBlob(discrete, publicInput);
    if (publicOutput || key.privateKey === null) return this.finished(target, content + publicContent(key.publicKey, asDer));
    if (cipher.cipher !== null && pass.output === null) return this.refuse(NO_OUTPUT_PASS_PHRASE);
    return this.finished(target, content + keyContent(host, key.privateKey, { cipher: cipher.cipher, passPhrase: pass.output, traditional: true, der: asDer }));
  }

  private refuseBlob({ q }: DsaDomain, publicInput: boolean): void {
    const form = this.line.value('outform') ?? '';
    const isVaulted = /^pvk$/i.test(form);
    if (!isVaulted && !/^m/i.test(form)) return;
    if (isVaulted && publicInput) this.refuse('PVK form impossible with public key input');
    if (bitLength(q) !== BLOB_SUBPRIME_BITS) this.refuse('unable to write key', printErrors(this.host, [NOT_BLOB_SIZES]));
    this.refuse(notImplemented(`dsa -outform ${form}`).stderr);
  }
}

function runner(table: typeof DSA_OPTIONS, command: new (host: OpenSslHost, line: CommandLine) => { run(): OpenSslResult }, refusalStatus = 1) {
  return (host: OpenSslHost, argv: readonly string[]): OpenSslResult => {
    const parsed = parseCommandLine(table, argv);
    if (parsed.ok === false) return parsed.result.exitCode === 0 ? parsed.result : { ...parsed.result, exitCode: refusalStatus };
    return resultOf(() => new command(host, parsed.line).run());
  };
}

export const runDsaparam = runner(DSAPARAM_OPTIONS, DsaParameterCommand);
export const runGendsa = runner(GENDSA_OPTIONS, GenerateDsaKeyCommand);
export const runDsa = runner(DSA_OPTIONS, DsaKeyCommand, 0);

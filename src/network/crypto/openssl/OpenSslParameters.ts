import { modpGroup, MODP_GROUPS } from '@/crypto/dh/modp';
import { generatePrime, isProbablePrime } from '@/crypto/numbers/primes';
import type { DhParameters } from '@/network/pki/pem';
import { CommandSession, resultOf } from './CommandSession';
import { withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText } from './OpenSslIo';
import { keyParametersContent, keyParametersFrom, keyParametersText, NO_SUPPORTED_DATA } from './KeyParameters';
import { numberError, parseCommandLine, parseLong, type CommandLine } from './OpenSslOptions';
import { beyondComputation, LARGEST_COMPUTED_SAFE_PRIME } from './OpenSslPrime';
import { DHPARAM_OPTIONS, PKEYPARAM_OPTIONS } from './UtilityOptionTables';

const DEFAULT_BITS = 2048;
const SMALLEST_MODULUS = 512;
const LARGEST_MODULUS = 10000;
const CHECK_ROUNDS = 64;
const TEXT_INDENT = 4;

const CONGRUENCES: Readonly<Record<number, { readonly modulus: bigint; readonly remainder: bigint }>> = {
  2: { modulus: 24n, remainder: 23n }, 3: { modulus: 12n, remainder: 11n }, 5: { modulus: 60n, remainder: 59n },
};

const PROGRESS = ['.', '+', '*'] as const;

const modulusError = (code: number, reason: string, line: number): QueuedError =>
  ({ code: 0x02800000 + code, library: 'Diffie-Hellman routines', routine: 'dh_builtin_genparams', reason, file: '../crypto/dh/dh_gen.c', line });

function isSafePrime(prime: bigint): boolean {
  return isProbablePrime(prime, 8) && isProbablePrime(prime >> 1n, 8);
}

class DhParameterCommand extends CommandSession {
  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) { super(); }

  run(): OpenSslResult {
    const { line, host } = this;
    const generator = Number(line.lastOf(['2', '3', '5']) ?? 0);
    const bits = this.requestedBits(generator !== 0);
    if (line.has('dsaparam') && generator !== 0) this.refuse('Error, generator may not be chosen for DSA parameters');
    if (line.has('dsaparam')) this.refuse('openssl: dhparam: -dsaparam is not implemented in this simulator');
    const asDer = line.wantsDer();
    const target = { path: line.value('out'), mode: asDer ? 'binary' as const : 'text' as const };
    const refusal = outputRefusal(host, target);
    if (refusal !== null) this.refuse(refusal);
    const parameters = bits === null ? this.loaded() : this.generated(bits, generator === 0 ? 2 : generator);
    let content = line.has('text') ? keyParametersText({ kind: 'DH', parameters }, TEXT_INDENT) : '';
    if (line.has('check')) this.say(isSafePrime(parameters.prime) ? 'DH parameters appear to be ok.' : this.refuse('Error, invalid parameters generated'));
    if (!line.has('noout')) content += keyParametersContent({ kind: 'DH', parameters }, asDer);
    return finishWith(host, target, content, this.messages.join('\n'));
  }

  private requestedBits(generatorGiven: boolean): number | null {
    const { line } = this;
    if (line.rest.length > 1) return this.refuse('dhparam: Use -help for summary.');
    if (line.rest.length === 0) return generatorGiven ? DEFAULT_BITS : null;
    const bits = parseLong(line.rest[0]);
    if (bits === null) return this.refuse(numberError('dhparam', line.rest[0]), 'dhparam: Use -help for summary.');
    return bits <= 0 ? this.refuse('dhparam: Use -help for summary.') : bits;
  }

  private loaded(): DhParameters {
    const { line, host } = this;
    const asDer = line.wantsDer('inform');
    const text = this.obtained(readInputText(host, line.value('in'), asDer ? 'binary' : 'text'));
    const parameters = keyParametersFrom(text, asDer);
    if (parameters === null) return this.refuse(withErrors(host, 'Error, unable to load parameters', [NO_SUPPORTED_DATA(asDer ? 'DER' : 'PEM')]));
    return parameters.kind === 'DH' ? parameters.parameters : this.refuse('Error, unable to load DH parameters');
  }

  private generated(bits: number, generator: number): DhParameters {
    this.say(`Generating DH parameters, ${bits} bit long safe prime`);
    const failed = (error: QueuedError): never => this.refuse(withErrors(this.host, 'dhparam: Generating DH key parameters failed', [error]));
    if (bits > LARGEST_MODULUS) failed(modulusError(0x67, 'modulus too large', 163));
    if (bits < SMALLEST_MODULUS) failed(modulusError(0x7e, 'modulus too small', 168));
    const congruence = CONGRUENCES[generator];
    const published = [...MODP_GROUPS.keys()].map((id) => modpGroup(id)!)
      .find((group) => group.bits === bits && group.prime % congruence.modulus === congruence.remainder);
    if (published !== undefined) {
      this.say(`.${'++*'.repeat(CHECK_ROUNDS)}`);
      return { prime: published.prime, generator: BigInt(generator) };
    }
    if (bits > LARGEST_COMPUTED_SAFE_PRIME) return this.refuse(beyondComputation('dhparam', bits));
    let progress = '';
    const prime = generatePrime(bits, {
      safe: true, congruence, random: (length) => this.host.randomBytes(length), progress: (event) => { progress += PROGRESS[event as 0 | 1 | 2]; },
    });
    this.say(progress);
    return { prime, generator: BigInt(generator) };
  }
}

export function runDhparam(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(DHPARAM_OPTIONS, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new DhParameterCommand(host, parsed.line).run());
}

export function runPkeyparam(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKEYPARAM_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const read = readInputText(host, line.value('in'));
  if (read.ok === false) return fail(read.error);
  const target = { path: line.value('out'), mode: 'text' as const };
  const refusal = outputRefusal(host, target);
  if (refusal !== null) return fail(refusal);
  const parameters = keyParametersFrom(read.value, false);
  if (parameters === null) return fail(withErrors(host, 'Error reading parameters', [NO_SUPPORTED_DATA('PEM')]));
  if (line.has('check') && parameters.kind === 'DH' && !isSafePrime(parameters.parameters.prime)) return fail('Parameters are invalid');
  return finishWith(host, target, [
    line.has('check') ? 'Parameters are valid\n' : '', line.has('noout') ? '' : keyParametersContent(parameters, false),
    line.has('text') ? keyParametersText(parameters) : '',
  ].join(''));
}

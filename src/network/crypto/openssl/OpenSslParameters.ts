import { generateDsaDomain, type DsaDomain } from '@/crypto/dsa';
import { isProbablePrime } from '@/crypto/numbers/primes';
import type { DhParameters } from '@/network/pki/pem';
import { CommandSession, resultOf } from './CommandSession';
import { generateSafePrimeParameters } from './KeyGeneration';
import { withErrors } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText } from './OpenSslIo';
import { keyParametersContent, keyParametersFrom, keyParametersText, NO_SUPPORTED_DATA, type KeyParameters } from './KeyParameters';
import { numberError, parseCommandLine, parseLong, type CommandLine } from './OpenSslOptions';
import { beyondComputation } from './OpenSslPrime';
import { DHPARAM_OPTIONS, PKEYPARAM_OPTIONS } from './UtilityOptionTables';

const DEFAULT_BITS = 2048;
const DSA_SUBPRIME_BITS = 224;
const TEXT_INDENT = 4;

const PROGRESS = ['.', '+', '*', '\n'] as const;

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
    const asDer = line.wantsDer();
    const target = { path: line.value('out'), mode: asDer ? 'binary' as const : 'text' as const };
    const refusal = outputRefusal(host, target);
    if (refusal !== null) this.refuse(refusal);
    const parameters = line.has('dsaparam') ? this.fromDsa(bits) : bits === null ? this.loaded() : this.generated(bits, generator === 0 ? 2 : generator);
    let content = line.has('text') ? keyParametersText({ kind: 'DH', parameters }, TEXT_INDENT) : '';
    if (line.has('check')) this.say((isSafePrime(parameters.prime) || parameters.subprime !== undefined) ? 'DH parameters appear to be ok.' : this.refuse('Error, invalid parameters generated'));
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

  private read(): KeyParameters {
    const { line, host } = this;
    const asDer = line.wantsDer('inform');
    const text = this.obtained(readInputText(host, line.value('in'), asDer ? 'binary' : 'text'));
    return keyParametersFrom(text, asDer) ?? this.refuse(withErrors(host, 'Error, unable to load parameters', [NO_SUPPORTED_DATA(asDer ? 'DER' : 'PEM')]));
  }

  private loaded(): DhParameters {
    const parameters = this.read();
    return parameters.kind === 'DH' ? parameters.parameters : this.refuse('Error, unable to load DH parameters');
  }

  private fromDsa(bits: number | null): DhParameters {
    const { p, q, g } = bits === null ? this.readDomain() : this.generatedDomain(bits);
    return { prime: p, generator: g, subprime: q };
  }

  private readDomain(): DsaDomain {
    const parameters = this.read();
    return parameters.kind === 'DSA' ? parameters.domain : this.refuse('Error, unable to load DSA parameters');
  }

  private generatedDomain(bits: number): DsaDomain {
    this.say(`Generating DSA parameters, ${bits} bit long prime`);
    let progress = '';
    const domain = generateDsaDomain({
      primeBits: bits, subprimeBits: DSA_SUBPRIME_BITS, random: (length) => this.host.randomBytes(length), progress: (event) => { progress += PROGRESS[event]; },
    });
    if (domain === null) return this.refuse('dhparam: Generating DSA key parameters failed');
    this.say(progress.replace(/\n$/, ''));
    return domain;
  }

  private generated(bits: number, generator: number): DhParameters {
    this.say(`Generating DH parameters, ${bits} bit long safe prime`);
    let progress = '';
    const made = generateSafePrimeParameters(bits, generator, (length) => this.host.randomBytes(length), (event) => { progress += PROGRESS[event]; });
    if ('errors' in made) return this.refuse(withErrors(this.host, 'dhparam: Generating DH key parameters failed', made.errors));
    if ('unimplemented' in made) return this.refuse(beyondComputation('dhparam', bits));
    this.say(progress.replace(/\n$/, ''));
    return made;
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
  if (line.has('check') && parameters.kind === 'DH' && parameters.parameters.subprime === undefined && !isSafePrime(parameters.parameters.prime)) return fail('Parameters are invalid');
  return finishWith(host, target, [
    line.has('check') ? 'Parameters are valid\n' : '', line.has('noout') ? '' : keyParametersContent(parameters, false),
    line.has('text') ? keyParametersText(parameters) : '',
  ].join(''));
}

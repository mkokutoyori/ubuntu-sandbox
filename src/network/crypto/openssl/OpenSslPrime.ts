import { generatePrime, isProbablePrime } from '@/crypto/numbers/primes';
import { fail, ok, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { parseCommandLine, parseLong, type CommandLine } from './OpenSslOptions';
import { PRIME_OPTIONS } from './UtilityOptionTables';

const SMALLEST_PRIME_BITS = 2;
const SMALLEST_SAFE_PRIME_BITS = 6;
const SEVEN_BITS = 3;
export const LARGEST_COMPUTED_SAFE_PRIME = 512;

export const beyondComputation = (command: string, bits: number): string =>
  `openssl: ${command}: a freshly generated ${bits}-bit safe prime takes too long to compute in this simulator (at most ${LARGEST_COMPUTED_SAFE_PRIME} bits)`;

const hexadecimal = (value: bigint): string => value.toString(16).toUpperCase();

function parsedNumber(text: string, hex: boolean): bigint | null {
  const match = (hex ? /^(-?)([0-9a-fA-F]+)/ : /^(-?)(\d+)/).exec(text);
  if (match === null) return null;
  const magnitude = BigInt(hex ? `0x${match[2]}` : match[2]);
  return match[1] === '-' ? -magnitude : magnitude;
}

function generated(host: OpenSslHost, line: CommandLine): OpenSslResult {
  const bits = parseLong(line.value('bits') ?? '0') ?? 0;
  if (bits === 0) return fail('Specify the number of bits.');
  const safe = line.has('safe');
  if (bits < SMALLEST_PRIME_BITS || (safe && bits < SMALLEST_SAFE_PRIME_BITS && bits !== SEVEN_BITS)) return fail('Failed to generate prime.');
  if (safe && bits > LARGEST_COMPUTED_SAFE_PRIME) return fail(beyondComputation('prime', bits));
  const prime = generatePrime(bits, { random: (length) => host.randomBytes(length), safe });
  if (!line.has('hex')) return ok(prime.toString());
  const digits = hexadecimal(prime);
  return ok(digits.length % 2 === 0 ? digits : `0${digits}`);
}

export function runPrime(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PRIME_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.has('generate') === (line.rest.length > 0)) return line.usageError();
  if (line.has('generate')) return generated(host, line);
  const lines: string[] = [];
  for (const text of line.rest) {
    const value = parsedNumber(text, line.has('hex'));
    if (value === null) return { output: lines.join('\n'), stderr: `Failed to process value (${text})`, exitCode: 1 };
    lines.push(`${hexadecimal(value)} (${text}) ${isProbablePrime(value) ? 'is' : 'is not'} prime`);
  }
  return ok(lines.join('\n'));
}

import { bytesToFileText, bytesToHex, fileTextToBytes } from '@/crypto/encoding';
import { fetchUnsupported, withErrors } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, readInputText, type OutputTarget } from './OpenSslIo';
import { macAlgorithmNamed } from './MacAlgorithms';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { ParameterRefusal, ProviderParameters } from './ProviderParameters';
import { MAC_OPTIONS } from './UtilityOptionTables';

export function algorithmOptions(line: CommandLine, listed: string, named: readonly string[]): readonly string[] {
  return line.inOrder().flatMap(([name, value]) => (name === listed ? [value] : named.includes(name) ? [`${name}:${value}`] : []));
}

export function unknownAlgorithm(host: OpenSslHost, line: CommandLine, kind: string, name: string): OpenSslResult {
  return fail(withErrors(host, `Invalid ${kind} name ${name}\n${line.prog}: Use -help for summary.`, [fetchUnsupported(`${name} : 0`, '<null>')]));
}

export function refusedParameters(host: OpenSslHost, run: () => OpenSslResult): OpenSslResult {
  try { return run(); } catch (error) {
    if (error instanceof ParameterRefusal) return fail(withErrors(host, error.summary, error.queue));
    throw error;
  }
}

export function runMac(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(MAC_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length !== 1) return line.usageError();
  const algorithm = macAlgorithmNamed(line.rest[0]);
  if (algorithm === undefined) return unknownAlgorithm(host, line, 'MAC', line.rest[0]);
  return refusedParameters(host, () => {
    const initialize = algorithm.configure(ProviderParameters.parse(algorithmOptions(line, 'macopt', ['cipher', 'digest']), algorithm.types));
    const read = readInputText(host, line.value('in'), line.value('in') === undefined || line.value('in') === '-' ? 'text' : 'binary');
    if (read.ok === false) return fail(read.error);
    const target: OutputTarget = { path: line.value('out'), mode: line.has('binary') ? 'binary' : 'text' };
    const refusal = outputRefusal(host, target);
    if (refusal !== null) return fail(refusal);
    const code = initialize()(fileTextToBytes(read.value));
    const text = line.has('binary') ? bytesToFileText(code) : bytesToHex(code).toUpperCase();
    return finishWith(host, target, text);
  });
}

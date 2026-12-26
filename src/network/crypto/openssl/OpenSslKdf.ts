import { bytesToFileText, bytesToHex } from '@/crypto/encoding';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, outputRefusal, type OutputTarget } from './OpenSslIo';
import { kdfAlgorithmNamed } from './KdfAlgorithms';
import { algorithmOptions, refusedParameters, unknownAlgorithm } from './OpenSslMac';
import { parseCommandLine } from './OpenSslOptions';
import { ProviderParameters } from './ProviderParameters';
import { KDF_OPTIONS } from './UtilityOptionTables';

export function runKdf(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(KDF_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length !== 1) return line.usageError();
  const algorithm = kdfAlgorithmNamed(line.rest[0]);
  if (algorithm === undefined) return unknownAlgorithm(host, line, 'KDF', line.rest[0]);
  return refusedParameters(host, () => {
    const derive = algorithm.configure(ProviderParameters.parse(algorithmOptions(line, 'kdfopt', ['cipher', 'digest', 'mac']), algorithm.types));
    const target: OutputTarget = { path: line.value('out'), mode: line.has('binary') ? 'binary' : 'text' };
    const refusal = outputRefusal(host, target);
    if (refusal !== null) return fail(refusal);
    const length = Number.parseInt(line.value('keylen') ?? '', 10);
    if (!(length > 0)) return fail('Invalid derived key length.');
    const key = derive(length);
    return finishWith(host, target, line.has('binary') ? bytesToFileText(key) : `${bytesToHex(key).toUpperCase().replace(/..(?=.)/g, '$&:')}\n\n`);
  });
}

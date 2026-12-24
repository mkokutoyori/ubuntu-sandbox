import { RMAN_ERRORS, rmanMessage } from './RmanMessages';

interface CompressionAlgorithm {
  readonly name: string;
  readonly initialRelease: string;
  readonly terminalRelease?: string;
}

const CATALOGUED_ALGORITHMS: ReadonlyArray<CompressionAlgorithm> = [
  { name: 'BZIP2', initialRelease: '10.0.0.0.0', terminalRelease: '11.2.0.0.0' },
  { name: 'BASIC', initialRelease: '10.0.0.0.0' },
  { name: 'LOW', initialRelease: '11.2.0.0.0' },
  { name: 'ZLIB', initialRelease: '11.0.0.0.0', terminalRelease: '11.2.0.0.0' },
  { name: 'MEDIUM', initialRelease: '11.2.0.0.0' },
  { name: 'HIGH', initialRelease: '11.2.0.0.0' },
  { name: 'ZSTD', initialRelease: '19.0.0.0.0' },
];

const DEFAULT_RELEASE = 'DEFAULT';

function fiveNumbers(release: string): number[] {
  const numbers = release.split('.').map(Number);
  return Array.from({ length: 5 }, (_, position) => numbers[position] ?? 0);
}

function isBefore(left: string, right: string): boolean {
  const other = fiveNumbers(right);
  const gap = fiveNumbers(left).map((number, position) => number - other[position]).find(difference => difference !== 0);
  return gap !== undefined && gap < 0;
}

export function compressionAlgorithmRefusal(name: string, release: string = DEFAULT_RELEASE): string | null {
  const isDefault = release.toUpperCase() === DEFAULT_RELEASE;
  if (!isDefault && !/^\d+(?:\.\d+){0,4}$/.test(release)) return rmanMessage(RMAN_ERRORS.RMAN_06966, release);
  const available = CATALOGUED_ALGORITHMS.some(algorithm => algorithm.name === name.toUpperCase()
    && (isDefault ? algorithm.terminalRelease === undefined
      : !isBefore(release, algorithm.initialRelease) && (algorithm.terminalRelease === undefined || isBefore(release, algorithm.terminalRelease))));
  return available ? null : rmanMessage(RMAN_ERRORS.RMAN_06806, name, isDefault ? DEFAULT_RELEASE : fiveNumbers(release).join('.'));
}

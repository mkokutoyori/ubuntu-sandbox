import type { AptConfiguration } from './AptConfiguration';

export interface AptEnvironment {
  exists(path: string): boolean;
  variable(name: string): string | undefined;
}

interface Compressor {
  readonly name: string;
  readonly extension: string;
  readonly binary: string;
  readonly cost: number;
  readonly compress: readonly string[];
  readonly uncompress: readonly string[];
}

const COMPRESSOR_PROGRAMS: ReadonlyArray<readonly [name: string, path: string]> = [
  ['gzip', '/bin/gzip'], ['bzip2', '/bin/bzip2'], ['xz', '/usr/bin/xz'], ['lz4', '/usr/bin/lz4'], ['zstd', '/usr/bin/zstd'],
];

const COMPRESSION_TYPES: ReadonlyArray<readonly [extension: string, name: string]> = [
  ['xz', 'xz'], ['bz2', 'bzip2'], ['lzma', 'lzma'], ['gz', 'gzip'], ['lz4', 'lz4'], ['zst', 'zstd'],
];

const COMPRESSORS: readonly Compressor[] = [
  { name: 'zstd', extension: '.zst', binary: 'zstd', cost: 60, compress: ['-19'], uncompress: ['-d'] },
  { name: 'lz4', extension: '.lz4', binary: 'lz4', cost: 50, compress: ['-1'], uncompress: ['-d'] },
  { name: 'gzip', extension: '.gz', binary: 'gzip', cost: 100, compress: ['-6n'], uncompress: ['-d'] },
  { name: 'xz', extension: '.xz', binary: 'xz', cost: 200, compress: ['-6'], uncompress: ['-d'] },
  { name: 'bzip2', extension: '.bz2', binary: 'bzip2', cost: 300, compress: ['-6'], uncompress: ['-d'] },
  { name: 'lzma', extension: '.lzma', binary: 'lzma', cost: 400, compress: ['-6'], uncompress: ['-d'] },
];

const setIfEmpty = (configuration: AptConfiguration, name: string, value: string): void => {
  if (configuration.find(name) === '') configuration.set(name, value);
};

function setList(configuration: AptConfiguration, name: string, values: readonly string[]): void {
  configuration.clear(name);
  for (const value of values) configuration.set(`${name}::`, value);
}

function applyLzmaDefaults(configuration: AptConfiguration, host: AptEnvironment): void {
  const xz = configuration.find('Dir::Bin::xz');
  const throughXz = host.exists(xz);
  if (throughXz) {
    configuration.set('Dir::Bin::lzma', xz);
    configuration.set('APT::Compressor::lzma::Binary', 'xz');
  } else {
    setIfEmpty(configuration, 'Dir::Bin::lzma', '/usr/bin/lzma');
  }
  const format = throughXz ? '--format=lzma' : '--suffix=';
  for (const [name, level] of [['CompressArg', '-6'], ['UncompressArg', '-d']]) {
    const key = `APT::Compressor::lzma::${name}`;
    if (!configuration.exists(key)) for (const value of [format, level]) configuration.set(`${key}::`, value);
  }
}

function compressors(configuration: AptConfiguration, host: AptEnvironment): Compressor[] {
  const configured = (name: string, defaults: Compressor): Compressor => {
    const key = `APT::Compressor::${name}`;
    const list = (setting: string, fallback: readonly string[]): readonly string[] => (configuration.exists(`${key}::${setting}`) ? configuration.valueList(`${key}::${setting}`) : fallback);
    return {
      name: configuration.find(`${key}::Name`, name), extension: configuration.find(`${key}::Extension`, defaults.extension),
      binary: configuration.find(`${key}::Binary`, defaults.binary), cost: configuration.findInteger(`${key}::Cost`, defaults.cost),
      compress: list('CompressArg', defaults.compress), uncompress: list('UncompressArg', defaults.uncompress),
    };
  };
  const shipped = COMPRESSORS.map((compressor) => (host.exists(configuration.find(`Dir::Bin::${compressor.name}`))
    ? configured(compressor.name, compressor)
    : configured(compressor.name, { ...compressor, binary: 'false', compress: [], uncompress: [] })));
  return [configured('.', { name: '.', extension: '', binary: '', cost: 0, compress: [], uncompress: [] }), ...shipped];
}

function environmentLanguages(host: AptEnvironment): string[] {
  const locale = host.variable('LC_ALL') || host.variable('LC_MESSAGES') || host.variable('LANG') || 'C';
  const shortLength = locale.includes('_') ? locale.indexOf('_') : 2;
  const suffix = locale.search(/[.@]/);
  const long = locale === 'POSIX' ? 'C' : locale.slice(0, suffix >= 0 ? suffix : shortLength + 3);
  const short = long.slice(0, shortLength);
  if (short === 'C') return ['en'];
  const fallbacks = (host.variable('LANGUAGE') ?? '').split(':').filter((code) => code !== '' && code !== 'en' && code !== long && code !== short);
  return [...new Set([long, short, ...[...new Set(fallbacks)].slice(0, 3)])];
}

function languages(configuration: AptConfiguration, host: AptEnvironment): string[] {
  const listed = configuration.valueList('Acquire::Languages');
  const single = configuration.find('Acquire::Languages');
  const wanted = listed.length > 0 ? listed : single !== '' ? single.split(',') : ['environment', 'en'];
  const codes = wanted.flatMap((code) => (code === 'environment' ? environmentLanguages(host) : [code])).filter((code) => code !== 'none');
  const listsPresent = host.exists(configuration.findDirectory('Dir::State::lists').replace(/\/$/, ''));
  return codes.length === 0 ? ['none'] : [...new Set([...codes, ...(listsPresent ? ['none'] : [])])];
}

export function deriveAptSettings(configuration: AptConfiguration, host: AptEnvironment): void {
  setList(configuration, 'Acquire::Languages', languages(configuration, host));
  setList(configuration, 'APT::Architectures', [...new Set([configuration.find('APT::Architecture'), ...configuration.valueList('APT::Architectures')])]);
  for (const [name, path] of COMPRESSOR_PROGRAMS) setIfEmpty(configuration, `Dir::Bin::${name}`, path);
  applyLzmaDefaults(configuration, host);
  for (const [extension, name] of COMPRESSION_TYPES) setIfEmpty(configuration, `Acquire::CompressionTypes::${extension}`, name);
  const found = compressors(configuration, host);
  configuration.clear('APT::Compressor');
  for (const compressor of found) {
    const key = `APT::Compressor::${compressor.name}`;
    configuration.set(`${key}::Name`, compressor.name);
    configuration.set(`${key}::Extension`, compressor.extension);
    configuration.set(`${key}::Binary`, compressor.binary);
    configuration.set(`${key}::Cost`, String(compressor.cost));
    for (const argument of compressor.compress) configuration.set(`${key}::CompressArg::`, argument);
    for (const argument of compressor.uncompress) configuration.set(`${key}::UncompressArg::`, argument);
  }
  const profiles = host.variable('DEB_BUILD_PROFILES');
  setList(configuration, 'APT::Build-Profiles', profiles ? profiles.split(' ') : configuration.valueList('APT::Build-Profiles'));
}

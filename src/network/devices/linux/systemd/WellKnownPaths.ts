import { UNIT_LOOKUP_PATHS } from './UnitLookupPaths';

export interface PathLookupHost {
  readonly environment: Readonly<Record<string, string>>;
  readonly home: string;
  readonly machine: string;
  isDirectory(path: string): boolean;
}

type PathRule = (host: PathLookupHost) => string | null;
type SearchRule = (host: PathLookupHost) => readonly string[];
type KnownPath = { readonly name: string } & ({ readonly path: PathRule } | { readonly search: SearchRule });

const isAbsolute = (path: string | undefined): path is string => path !== undefined && path.startsWith('/');
const join = (directory: string, suffix: string): string => `${directory.replace(/\/+$/, '')}/${suffix.replace(/^\/+/, '')}`;
const libraryTuple = ({ machine }: PathLookupHost): string => `${machine}-linux-gnu`;
const withBinaries = (...prefixes: readonly string[]): string[] => prefixes.flatMap((prefix) => [`${prefix}/sbin`, `${prefix}/bin`]);

const DEFAULT_BINARIES = withBinaries('/usr/local', '/usr', '');
const DIRECTORY_VARIABLES = ['TMPDIR', 'TEMP', 'TMP'];

const fixed = (path: string): PathRule => () => path;

const temporary = (fallback: string): PathRule => ({ environment, isDirectory }) => DIRECTORY_VARIABLES
  .map((name) => environment[name]).find((path) => isAbsolute(path) && !/\/\.{0,2}(\/|$)/.test(path.replace(/\/$/, '')) && isDirectory(path)) ?? fallback;

const inHome = (suffix: string | ((host: PathLookupHost) => string), variable?: string): PathRule => (host) => {
  const chosen = variable === undefined ? undefined : host.environment[variable];
  return isAbsolute(chosen) ? chosen : join(host.home, typeof suffix === 'string' ? suffix : suffix(host));
};

const userDirectory = (field: string, readFile: UserDirectoriesReader): PathRule => (host) => {
  const configuration = inHome('.config', 'XDG_CONFIG_HOME')(host)!;
  for (const raw of (readFile(join(configuration, 'user-dirs.dirs')) ?? '').split('\n')) {
    const line = raw.trim();
    if (!line.startsWith(field)) continue;
    const value = /^\s*=\s*"(.*)"/.exec(line.slice(field.length))?.[1];
    if (value === undefined) continue;
    if (value.startsWith('$HOME/')) return join(host.home, value.slice('$HOME/'.length));
    if (value === '$HOME') return host.home;
    if (value.startsWith('/')) return value;
  }
  return field === 'XDG_DESKTOP_DIR' ? join(host.home, 'Desktop') : host.home;
};

export type UserDirectoriesReader = (path: string) => string | null;

const search = (
  directories: SearchRule, options: { readonly home?: string; readonly homeSuffix?: string | ((host: PathLookupHost) => string); readonly list?: string; readonly listSuffices?: boolean } = {},
): SearchRule => (host) => {
  const { environment } = host;
  const given = options.list === undefined ? undefined : environment[options.list];
  if (given !== undefined && options.listSuffices === true) return given.split(':').filter(Boolean);
  const listed = given === undefined ? directories(host) : given.split(':').filter(Boolean);
  const named = options.home === undefined ? undefined : environment[options.home];
  if (isAbsolute(named)) return [named, ...listed];
  if (options.homeSuffix === undefined || !isAbsolute(environment.HOME)) return listed;
  return [join(environment.HOME, typeof options.homeSuffix === 'string' ? options.homeSuffix : options.homeSuffix(host)), ...listed];
};

const overridableBy = (variable: string, directories: SearchRule): SearchRule => (host) => {
  const given = host.environment[variable];
  if (given === undefined) return directories(host);
  const listed = given.split(':').filter(Boolean);
  return given.endsWith(':') ? [...listed, ...directories(host)] : listed;
};

function userUnitDirectories(host: PathLookupHost): string[] {
  const { environment, home } = host;
  const configuration = join(environment.XDG_CONFIG_HOME ?? join(home, '.config'), 'systemd');
  const runtime = environment.XDG_RUNTIME_DIR === undefined ? null : join(environment.XDG_RUNTIME_DIR, 'systemd');
  const inRuntime = (name: string): string[] => (runtime === null ? [] : [`${runtime}/${name}`]);
  const each = (list: string | undefined, fallback: readonly string[]): string[] => (list?.split(':').filter(Boolean) ?? fallback).map((directory) => join(directory, 'systemd/user'));
  return [...new Set([
    `${configuration}/user.control`, ...inRuntime('user.control'), ...inRuntime('transient'), ...inRuntime('generator.early'), `${configuration}/user`,
    ...each(environment.XDG_CONFIG_DIRS, ['/etc/xdg']), '/etc/systemd/user', ...inRuntime('user'), '/run/systemd/user', ...inRuntime('generator'),
    join(environment.XDG_DATA_HOME ?? join(home, '.local/share'), 'systemd/user'), ...each(environment.XDG_DATA_DIRS, ['/usr/local/share', '/usr/share']),
    '/usr/local/lib/systemd/user', '/usr/local/share/systemd/user', '/usr/lib/systemd/user', '/usr/share/systemd/user', ...inRuntime('generator.late'),
  ])];
}

const generators = (scope: 'system' | 'user', shipped: string): SearchRule => overridableBy('SYSTEMD_GENERATOR_PATH', () => [
  `/run/systemd/${scope}-generators`, `/etc/systemd/${scope}-generators`, `/usr/local/lib/systemd/${scope}-generators`, shipped,
]);

export function wellKnownPaths(readFile: UserDirectoriesReader): readonly KnownPath[] {
  const userFolder = (name: string, field: string): KnownPath => ({ name, path: userDirectory(field, readFile) });
  return [
    { name: 'temporary', path: temporary('/tmp') },
    { name: 'temporary-large', path: temporary('/var/tmp') },
    { name: 'system-binaries', path: fixed('/usr/bin') },
    { name: 'system-include', path: fixed('/usr/include') },
    { name: 'system-library-private', path: fixed('/usr/lib') },
    { name: 'system-library-arch', path: (host) => `/usr/lib/${libraryTuple(host)}` },
    { name: 'system-shared', path: fixed('/usr/share') },
    { name: 'system-configuration-factory', path: fixed('/usr/share/factory/etc') },
    { name: 'system-state-factory', path: fixed('/usr/share/factory/var') },
    { name: 'system-configuration', path: fixed('/etc') },
    { name: 'system-runtime', path: fixed('/run') },
    { name: 'system-runtime-logs', path: fixed('/run/log') },
    { name: 'system-state-private', path: fixed('/var/lib') },
    { name: 'system-state-logs', path: fixed('/var/log') },
    { name: 'system-state-cache', path: fixed('/var/cache') },
    { name: 'system-state-spool', path: fixed('/var/spool') },
    { name: 'user-binaries', path: inHome('.local/bin') },
    { name: 'user-library-private', path: inHome('.local/lib') },
    { name: 'user-library-arch', path: inHome((host) => `.local/lib/${libraryTuple(host)}`) },
    { name: 'user-shared', path: inHome('.local/share', 'XDG_DATA_HOME') },
    { name: 'user-configuration', path: inHome('.config', 'XDG_CONFIG_HOME') },
    { name: 'user-runtime', path: ({ environment }) => (isAbsolute(environment.XDG_RUNTIME_DIR) ? environment.XDG_RUNTIME_DIR : null) },
    { name: 'user-state-cache', path: inHome('.cache', 'XDG_CACHE_HOME') },
    { name: 'user', path: ({ home }) => home },
    userFolder('user-documents', 'XDG_DOCUMENTS_DIR'),
    userFolder('user-music', 'XDG_MUSIC_DIR'),
    userFolder('user-pictures', 'XDG_PICTURES_DIR'),
    userFolder('user-videos', 'XDG_VIDEOS_DIR'),
    userFolder('user-download', 'XDG_DOWNLOAD_DIR'),
    userFolder('user-public', 'XDG_PUBLICSHARE_DIR'),
    userFolder('user-templates', 'XDG_TEMPLATES_DIR'),
    userFolder('user-desktop', 'XDG_DESKTOP_DIR'),
    { name: 'search-binaries', search: search(() => DEFAULT_BINARIES, { homeSuffix: '.local/bin', list: 'PATH', listSuffices: true }) },
    { name: 'search-binaries-default', search: () => DEFAULT_BINARIES },
    { name: 'search-library-private', search: search(() => ['/usr/local/lib', '/usr/lib', '/lib'], { homeSuffix: '.local/lib' }) },
    {
      name: 'search-library-arch',
      search: search((host) => [`/usr/lib/${libraryTuple(host)}`, `/lib/${libraryTuple(host)}`], { homeSuffix: (host) => `.local/lib/${libraryTuple(host)}`, list: 'LD_LIBRARY_PATH', listSuffices: true }),
    },
    { name: 'search-shared', search: search(() => ['/usr/local/share', '/usr/share'], { home: 'XDG_DATA_HOME', homeSuffix: '.local/share', list: 'XDG_DATA_DIRS' }) },
    { name: 'search-configuration-factory', search: () => ['/usr/local/share/factory/etc', '/usr/share/factory/etc'] },
    { name: 'search-state-factory', search: () => ['/usr/local/share/factory/var', '/usr/share/factory/var'] },
    { name: 'search-configuration', search: search(() => ['/etc'], { home: 'XDG_CONFIG_HOME', homeSuffix: '.config', list: 'XDG_CONFIG_DIRS' }) },
    { name: 'systemd-util', path: fixed('/lib/systemd') },
    { name: 'systemd-system-unit', path: fixed('/lib/systemd/system') },
    { name: 'systemd-system-preset', path: fixed('/lib/systemd/system-preset') },
    { name: 'systemd-system-conf', path: fixed('/etc/systemd/system') },
    { name: 'systemd-search-system-unit', search: overridableBy('SYSTEMD_UNIT_PATH', () => UNIT_LOOKUP_PATHS) },
    { name: 'systemd-system-generator', path: fixed('/lib/systemd/system-generators') },
    { name: 'systemd-search-system-generator', search: generators('system', '/lib/systemd/system-generators') },
    { name: 'systemd-user-unit', path: fixed('/usr/lib/systemd/user') },
    { name: 'systemd-user-preset', path: fixed('/lib/systemd/user-preset') },
    { name: 'systemd-user-conf', path: fixed('/etc/systemd/user') },
    { name: 'systemd-search-user-unit', search: overridableBy('SYSTEMD_UNIT_PATH', userUnitDirectories) },
    { name: 'systemd-search-user-generator', search: generators('user', '/usr/lib/systemd/user-generators') },
    { name: 'systemd-user-generator', path: fixed('/usr/lib/systemd/user-generators') },
    { name: 'systemd-sleep', path: fixed('/lib/systemd/system-sleep') },
    { name: 'systemd-shutdown', path: fixed('/lib/systemd/system-shutdown') },
    { name: 'tmpfiles', path: fixed('/usr/lib/tmpfiles.d') },
    { name: 'sysusers', path: fixed('/lib/sysusers.d') },
    { name: 'sysctl', path: fixed('/lib/sysctl.d') },
    { name: 'binfmt', path: fixed('/lib/binfmt.d') },
    { name: 'modules-load', path: fixed('/lib/modules-load.d') },
    { name: 'catalog', path: fixed('/usr/lib/systemd/catalog') },
    { name: 'systemd-search-network', search: () => ['/etc', '/run', '/usr/local/lib', '/usr/lib', '/lib'].map((directory) => `${directory}/systemd/network`) },
  ];
}

export function lookupPath(known: KnownPath, host: PathLookupHost, suffix: string | null): string | null {
  const extended = (path: string): string => (suffix === null ? path : join(path, suffix));
  if ('search' in known) return known.search(host).map(extended).join(':');
  const path = known.path(host);
  return path === null ? null : extended(path);
}

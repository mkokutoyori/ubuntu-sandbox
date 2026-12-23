import { discoverDropIns, type ConfigSource } from '../ConfigFiles';
import { ANSI_HIGHLIGHT_BLUE, ANSI_HIGHLIGHT_MAGENTA, painted } from '../systemctl/Highlight';
import type { AnalyzeOutcome } from './AnalyzeListings';

const VENDOR_SPLIT_USR = '/lib/';
const USR_PREFIXES: readonly string[] = ['/etc/', '/run/', '/usr/local/lib/', '/usr/lib/'];
const ALL_PREFIXES: readonly string[] = [...USR_PREFIXES, VENDOR_SPLIT_USR];
const COLLECTION_EXTENSIONS: Readonly<Record<string, string>> = {
  'udev/hwdb.d': '.hwdb', 'udev/rules.d': '.rules', 'kernel/install.d': '.install', 'systemd/ntp-units.d': '.list', 'systemd/relabel-extra.d': '.relabel',
  'systemd/system-preset': '.preset', 'systemd/user-preset': '.preset',
};

interface ConfigShape {
  readonly name: string;
  readonly prefixes: readonly string[];
  readonly collection: boolean;
  readonly extension: string;
}

function shapeOf(asked: string): ConfigShape {
  const name = asked.replace(/\/+$/, '') === 'environment.d' ? 'environment' : asked;
  const bare = name.replace(/\/+$/, '');
  const preset = bare === 'systemd/system-preset' || bare === 'systemd/user-preset';
  const usr = (name.startsWith('systemd/') && name.endsWith('.conf')) || bare === 'environment' || bare === 'systemd/user-preset';
  return {
    name, prefixes: usr ? USR_PREFIXES : bare === 'systemd/relabel-extra.d' ? ['/run/'] : ALL_PREFIXES,
    collection: bare.endsWith('.d') || preset, extension: COLLECTION_EXTENSIONS[bare] ?? '.conf',
  };
}

function shownFile(source: ConfigSource, path: string, color: boolean): string {
  return `${painted(`# ${path}`, ANSI_HIGHLIGHT_BLUE, color)}\n${(source.readFile(path) ?? '').replace(/\n$/, '')}`;
}

function shownConfig(source: ConfigSource, asked: string, color: boolean): string {
  const { name, prefixes, collection, extension } = shapeOf(asked);
  const main = collection ? undefined : prefixes.map((prefix) => `${prefix}${name}`).find((path) => source.readFile(path) !== null);
  const dropIns = discoverDropIns(source, prefixes.map((prefix) => `${prefix}${name}${collection ? '' : '.d'}`.replace(/\/$/, '')), extension);
  const missing = collection || main !== undefined ? '' : painted(`# Main configuration file ${name} not found`, ANSI_HIGHLIGHT_MAGENTA, color);
  const files = [...(main === undefined ? [] : [main]), ...dropIns.map(({ path }) => path)].map((path) => shownFile(source, path, color));
  return [missing, files.join('\n\n')].filter((part) => part !== '').join('\n');
}

export function catConfig(source: ConfigSource, asked: readonly string[], color: boolean): AnalyzeOutcome {
  const shown: string[] = [];
  for (const path of asked) {
    const prefix = path.startsWith('/') ? ALL_PREFIXES.find((candidate) => path.startsWith(candidate)) : '';
    if (prefix === undefined) return { output: shown.join('\n\n\n'), stderr: `Path ${path} does not start with any known prefix.`, exitCode: 1 };
    shown.push(shownConfig(source, path.slice(prefix.length), color));
  }
  return { output: shown.join('\n\n\n'), exitCode: 0 };
}

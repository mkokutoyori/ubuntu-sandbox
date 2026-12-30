import { fnmatch } from '../fs/Glob';

export interface KmodFiles {
  readFile(path: string): string | null;
  listDirectory(path: string): readonly { readonly name: string }[] | null;
  getType(path: string): string | null;
}

export type KmodReport = (site: string, message: string) => void;

export interface Softdep {
  readonly module: string;
  readonly pre: readonly string[];
  readonly post: readonly string[];
}

interface Pair {
  readonly key: string;
  readonly value: string;
}

export interface KmodConfig {
  readonly aliases: readonly Pair[];
  readonly blacklists: readonly string[];
  readonly options: readonly Pair[];
  readonly installCommands: readonly Pair[];
  readonly removeCommands: readonly Pair[];
  readonly softdeps: readonly Softdep[];
}

export const MODPROBE_DIRECTORIES = ['/etc/modprobe.d', '/run/modprobe.d', '/usr/local/lib/modprobe.d', '/lib/modprobe.d'];

const KERNEL_COMMAND_LINE = '/proc/cmdline';
const PARSE_SITE = '../libkmod/libkmod-config.c:712 kmod_config_parse()';
const DEPRECATED_SITE = '../libkmod/libkmod-config.c:708 kmod_config_parse()';
const FILTER_SITE = '../libkmod/libkmod-config.c:772 conf_files_filter_out()';

export function underscored(name: string): string | null {
  let result = '';
  for (let at = 0; at < name.length; at++) {
    if (name[at] === ']') return null;
    if (name[at] !== '[') { result += name[at] === '-' ? '_' : name[at]; continue; }
    const close = name.indexOf(']', at);
    if (close < 0) return null;
    result += name.slice(at, close + 1);
    at = close;
  }
  return result;
}

class ConfigBuilder implements KmodConfig {
  readonly aliases: Pair[] = [];
  readonly blacklists: string[] = [];
  readonly options: Pair[] = [];
  readonly installCommands: Pair[] = [];
  readonly removeCommands: Pair[] = [];
  readonly softdeps: Softdep[] = [];

  constructor(private readonly report: KmodReport) {}

  parse(path: string, text: string): void {
    let number = 0;
    let pending = '';
    for (const line of text.replace(/\n$/, '').split('\n')) {
      number++;
      if (line.endsWith('\\')) { pending += line.slice(0, -1); continue; }
      this.parseLine(path, number, pending + line);
      pending = '';
    }
    if (pending !== '') this.parseLine(path, number, pending);
  }

  private parseLine(path: string, number: number, line: string): void {
    if (line === '' || line.startsWith('#')) return;
    const words = /^[\t ]*([^\t ]+)(?:[\t ]+([^\t ]+))?(?:[\t ](.*))?$/.exec(line);
    if (words === null) return;
    const [, command, first, rest] = words;
    if (command === 'include' || command === 'config') {
      this.report(DEPRECATED_SITE, `${path}: command ${command} is deprecated and not parsed anymore`);
      return;
    }
    if (!this.accept(command, first === undefined ? null : underscored(first), rest ?? null)) {
      this.report(PARSE_SITE, `${path} line ${number}: ignoring bad line starting with '${command}'`);
    }
  }

  private accept(command: string, module: string | null, rest: string | null): boolean {
    if (module === null) return false;
    if (command === 'blacklist') { this.blacklists.push(module); return true; }
    if (rest === null || rest === '') return false;
    switch (command) {
      case 'alias': {
        const target = underscored(rest.trim().split(/[\t ]+/)[0]);
        if (target === null || target === '') return false;
        this.aliases.push({ key: module, value: target });
        return true;
      }
      case 'options': this.options.push({ key: module, value: rest }); return true;
      case 'install': this.installCommands.push({ key: module, value: rest }); return true;
      case 'remove': this.removeCommands.push({ key: module, value: rest }); return true;
      case 'softdep': this.softdeps.push({ module, ...softdepLists(rest) }); return true;
      default: return false;
    }
  }

  parseKernelCommandLine(text: string): void {
    for (const word of text.trim().split(/\s+/)) {
      const parameter = /^([^.=]+)\.([^.=]+(?:=.*)?)$/.exec(word);
      if (parameter === null) continue;
      const [, module, setting] = parameter;
      if (module === 'modprobe' && setting.startsWith('blacklist=')) {
        this.blacklists.push(...setting.slice('blacklist='.length).split(',').flatMap((name) => underscored(name) ?? []));
      } else this.options.push({ key: underscored(module) ?? module, value: setting });
    }
  }
}

function softdepLists(text: string): Omit<Softdep, 'module'> {
  const lists = { pre: [] as string[], post: [] as string[] };
  let into: string[] | null = null;
  for (const word of text.trim().split(/\s+/)) {
    if (word === 'pre:') into = lists.pre;
    else if (word === 'post:') into = lists.post;
    else into?.push(word);
  }
  return lists;
}

function configurationFiles(files: KmodFiles, paths: readonly string[], report: KmodReport): string[] {
  const chosen = new Map<string, string>();
  for (const path of paths) {
    if (files.getType(path) !== 'directory') {
      if (files.getType(path) !== null) chosen.set(path, path);
      continue;
    }
    for (const { name } of files.listDirectory(path) ?? []) {
      if (name.startsWith('.') || name.length < 6 || !/\.(conf|alias)$/.test(name)) continue;
      if (files.getType(`${path}/${name}`) === 'directory') report(FILTER_SITE, `Directories inside directories are not supported: ${path}/${name}`);
      else if (!chosen.has(name)) chosen.set(name, `${path}/${name}`);
    }
  }
  return [...chosen.keys()].sort().flatMap((name) => chosen.get(name) ?? []);
}

export function readKmodConfig(files: KmodFiles, report: KmodReport, paths: readonly string[] = MODPROBE_DIRECTORIES): KmodConfig {
  const config = new ConfigBuilder(report);
  for (const path of configurationFiles(files, paths, report)) config.parse(path, files.readFile(path) ?? '');
  config.parseKernelCommandLine(files.readFile(KERNEL_COMMAND_LINE) ?? '');
  return config;
}

export const commandFor = (commands: readonly Pair[], module: string): string | null =>
  commands.find(({ key }) => fnmatch(key, module))?.value ?? null;

export const softdepOf = (config: KmodConfig, module: string): Softdep | null =>
  config.softdeps.find((softdep) => fnmatch(softdep.module, module)) ?? null;

export const optionsFor = (config: KmodConfig, module: string, alias: string | null): string =>
  config.options.filter(({ key }) => key === module || (alias !== null && key === alias)).map(({ value }) => value).join(' ');

export function configurationLines(config: KmodConfig): string[] {
  const listed = (keyword: string, pairs: readonly Pair[]) => pairs.map(({ key, value }) => `${keyword} ${key} ${value}`);
  const dependencies = ({ pre, post }: Softdep) => [
    ...(pre.length === 0 ? [] : [`pre: ${pre.join(' ')}`]), ...(post.length === 0 ? [] : [`post: ${post.join(' ')}`]),
  ].join(' ');
  return [
    ...config.blacklists.map((module) => `blacklist ${module}`),
    ...listed('install', config.installCommands),
    ...listed('remove', config.removeCommands),
    ...listed('alias', config.aliases),
    ...listed('options', config.options),
    ...config.softdeps.map((softdep) => `softdep ${softdep.module} ${dependencies(softdep)}`),
  ];
}

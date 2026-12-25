import { LinkGroup, type Choice } from './LinkGroup';

export type AlternativesAction =
  | 'install' | 'set' | 'set-selections' | 'get-selections' | 'auto' | 'config' | 'all' | 'remove' | 'remove-all' | 'list' | 'query' | 'display';

export interface AlternativesRequest {
  action: AlternativesAction | 'help' | 'version';
  name: string;
  path: string;
  installed: LinkGroup | null;
  choice: Choice | null;
  verbosity: number;
  skipAuto: boolean;
  force: boolean;
  root: string;
  alternatives: string;
  administration: string;
  log: string;
}

export class BadUsage extends Error {}
export class AlternativesFailure extends Error {}

const NAME_ACTIONS: ReadonlySet<string> = new Set(['display', 'query', 'auto', 'config', 'list', 'remove-all']);
const LONE_ACTIONS: ReadonlySet<string> = new Set(['all', 'get-selections', 'set-selections']);

export function checkName(name: string): void {
  if (/[/ \t]/.test(name)) throw new AlternativesFailure(`alternative name (${name}) must not contain '/' and spaces`);
}

export function checkAbsolute(kind: 'link' | 'path', path: string): void {
  if (!path.startsWith('/')) throw new AlternativesFailure(`alternative ${kind} is not absolute as it should be: ${path}`);
}

function priorityOf(text: string): number {
  if (!/^\s*[+-]?\d+$/.test(text)) throw new BadUsage('priority must be an integer');
  const priority = Number(text);
  if (priority < -0x80000000 || priority > 0x7fffffff) throw new BadUsage('priority is out of range');
  return priority;
}

export function parseAlternativesArguments(args: readonly string[], defaults: Pick<AlternativesRequest, 'root' | 'alternatives' | 'administration' | 'log'>): AlternativesRequest {
  const request: AlternativesRequest = {
    action: 'help', name: '', path: '', installed: null, choice: null, verbosity: 0, skipAuto: false, force: false, ...defaults,
  };
  let chosen: AlternativesAction | null = null;
  const choose = (action: AlternativesAction): void => {
    if (chosen !== null) throw new BadUsage(`two commands specified: --${chosen} and --${action}`);
    chosen = action;
    request.action = action;
  };
  let at = 0;
  const take = (count: number, needs: string): readonly string[] => {
    if (args.length < at + count + 1) throw new BadUsage(`${args[at]} needs ${needs}`);
    const taken = args.slice(at + 1, at + 1 + count);
    at += count;
    return taken;
  };
  for (; at < args.length; at++) {
    const word = args[at];
    if (!word.startsWith('--')) throw new AlternativesFailure(`unknown argument '${word}'`);
    const option = word.slice(2);
    if (option === 'help' || option === 'version') return { ...request, action: option };
    if (option === 'quiet') request.verbosity = -1;
    else if (option === 'verbose') request.verbosity = 1;
    else if (option === 'debug') request.verbosity = 2;
    else if (option === 'skip-auto') request.skipAuto = true;
    else if (option === 'force') request.force = true;
    else if (option === 'install') {
      choose('install');
      const [link, name, file, priority] = take(4, '<link> <name> <path> <priority>');
      if (link === file) throw new BadUsage("<link> and <path> can't be the same");
      request.choice = { file, priority: priorityOf(priority), slaves: new Map() };
      request.name = name;
      request.installed = new LinkGroup(name);
      request.installed.status = 'auto';
      request.installed.setLink(link);
    } else if (option === 'remove' || option === 'set') {
      choose(option);
      [request.name, request.path] = take(2, '<name> <path>');
      checkName(request.name);
      checkAbsolute('path', request.path);
    } else if (NAME_ACTIONS.has(option)) {
      choose(option as AlternativesAction);
      [request.name] = take(1, '<name>');
      checkName(request.name);
    } else if (LONE_ACTIONS.has(option)) {
      choose(option as AlternativesAction);
    } else if (option === 'slave') {
      if (chosen !== 'install' || request.installed === null) throw new BadUsage('--slave only allowed with --install');
      const [link, name, file] = take(3, '<link> <name> <path>');
      const { installed } = request;
      if (link === file) throw new BadUsage("<link> and <path> can't be the same");
      if (installed.name === name) throw new BadUsage(`name ${name} is both primary and slave`);
      if (installed.link === link) throw new BadUsage(`link ${link} is both primary and slave`);
      if (installed.slave(name) !== undefined) throw new BadUsage(`duplicate slave name ${name}`);
      if (installed.slaves.some((slave) => slave.link === link)) throw new BadUsage(`duplicate slave link ${link}`);
      installed.addSlave(name, link);
      request.choice?.slaves.set(name, file);
    } else if (option === 'log') request.log = `${request.root}${take(1, 'a <file> argument')[0]}`;
    else if (option === 'altdir') request.alternatives = withoutRoot(take(1, 'a <directory> argument')[0], request.root);
    else if (option === 'admindir') [request.administration] = take(1, 'a <directory> argument');
    else if (option === 'instdir') {
      [request.root] = take(1, 'a <directory> argument');
      request.alternatives = withoutRoot(request.alternatives, request.root);
    } else if (option === 'root') {
      [request.root] = take(1, 'a <directory> argument');
      Object.assign(request, rootedDefaults(request.root));
    } else throw new BadUsage(`unknown option '${word}'`);
  }
  if (chosen === null) {
    throw new BadUsage('need --display, --query, --list, --get-selections, --config, --set, --set-selections, --install, --remove, --all, --remove-all or --auto');
  }
  return request;
}

const withoutRoot = (directory: string, root: string): string => (directory.startsWith(root) ? directory.slice(root.length) : directory);

export function rootedDefaults(root: string): Pick<AlternativesRequest, 'root' | 'alternatives' | 'administration' | 'log'> {
  return { root, alternatives: '/etc/alternatives', administration: `${root}/var/lib/dpkg/alternatives`, log: `${root}/var/log/alternatives.log` };
}

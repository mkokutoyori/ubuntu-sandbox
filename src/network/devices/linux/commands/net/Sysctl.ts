/**
 * `sysctl` — read and write kernel parameters.
 *
 * `/proc/sys` is the STORE and this command is only its reader, in that
 * order — `sysctl net.ipv4.conf.all.arp_ignore` and
 * `cat /proc/sys/net/ipv4/conf/all/arp_ignore` cannot answer differently
 * about the same machine, exactly as `lsmod` reads `/proc/modules`.
 *
 * Messages and exit codes are procps-ng's own (`src/sysctl.c`): a key
 * that does not exist fails with `cannot stat <path>` in both
 * directions, and a key whose projection is read-only refuses the write
 * with the EPERM branch rather than accepting it and doing nothing.
 */

import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { VirtualFileSystem } from '../../VirtualFileSystem';

export const PROC_SYS = '/proc/sys';
const DEFAULT_PRELOAD = '/etc/sysctl.conf';
const SYSTEM_DIRS = [
  '/etc/sysctl.d', '/run/sysctl.d', '/usr/local/lib/sysctl.d',
  '/usr/lib/sysctl.d', '/lib/sysctl.d',
];

interface SysctlResult { output: string; exitCode: number; stderr?: string }

export type SysctlFiles = Pick<VirtualFileSystem, 'readFile' | 'readRefusal' | 'absenceOf' | 'normalizePath' | 'globExpand' | 'listDirectory' | 'exists' | 'hasWriter' | 'writeFile'>;

export function loadSysctlFile(vfs: SysctlFiles, file: string, options: { readonly ignoreErrors: boolean; readonly quiet: boolean }): SysctlResult {
  return preload(vfs, { ...parseArgs([]), ...options }, file, '/');
}

interface SysctlOptions {
  unprivileged?: boolean;
  all: boolean;
  write: boolean;
  valuesOnly: boolean;
  namesOnly: boolean;
  quiet: boolean;
  ignoreErrors: boolean;
  pattern: string | null;
  preloads: boolean;
  attachedFile: string | null;
  system: boolean;
  params: string[];
}

function pathForKey(key: string): string {
  return `${PROC_SYS}/${key.replace(/\./g, '/')}`;
}

function keyForPath(path: string): string {
  return path.slice(PROC_SYS.length + 1).replace(/\//g, '.');
}

function parseArgs(args: string[]): SysctlOptions {
  const opts: SysctlOptions = {
    all: false, write: false, valuesOnly: false, namesOnly: false,
    quiet: false, ignoreErrors: false, pattern: null,
    preloads: false, attachedFile: null, system: false, params: [],
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-r' || arg === '--pattern') { opts.pattern = args[++i] ?? null; continue; }
    if (arg === '--system') { opts.system = true; continue; }
    if (arg === '--load') { opts.preloads = true; continue; }
    if (arg.startsWith('--load=')) { opts.preloads = true; opts.attachedFile = arg.slice('--load='.length); continue; }
    if (arg === '--all' || arg === '--values' || arg === '--names'
      || arg === '--quiet' || arg === '--ignore' || arg === '--write') {
      const long = arg.slice(2);
      if (long === 'all') opts.all = true;
      if (long === 'values') opts.valuesOnly = true;
      if (long === 'names') opts.namesOnly = true;
      if (long === 'quiet') opts.quiet = true;
      if (long === 'ignore') opts.ignoreErrors = true;
      if (long === 'write') opts.write = true;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1 && !arg.startsWith('--')) {
      for (const [at, flag] of [...arg.slice(1)].entries()) {
        if (flag === 'p' || flag === 'f') {
          opts.preloads = true;
          if (at + 2 < arg.length) opts.attachedFile = arg.slice(at + 2);
          break;
        }
        if (flag === 'a' || flag === 'A' || flag === 'X') opts.all = true;
        else if (flag === 'w') opts.write = true;
        else if (flag === 'n') opts.valuesOnly = true;
        else if (flag === 'N') opts.namesOnly = true;
        else if (flag === 'q') opts.quiet = true;
        else if (flag === 'e') opts.ignoreErrors = true;
      }
      continue;
    }
    if (arg.startsWith('--')) continue;
    opts.params.push(arg);
  }
  return opts;
}

function readValue(vfs: SysctlFiles, path: string): string | null {
  const raw = vfs.readFile(path);
  if (raw === null || raw === undefined) return null;
  return raw.replace(/\n+$/, '');
}

function renderLeaf(opts: SysctlOptions, key: string, value: string): string | null {
  if (opts.pattern && !new RegExp(opts.pattern).test(key)) return null;
  if (opts.namesOnly) return key;
  if (opts.valuesOnly) return value;
  return `${key} = ${value}`;
}

export function collectLeaves(vfs: SysctlFiles, dir: string): string[] {
  const out: string[] = [];
  const walk = (path: string): void => {
    const entries = (vfs.listDirectory(path) ?? [])
      .filter(e => e.name !== '.' && e.name !== '..')
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const child = `${path}/${entry.name}`;
      if (entry.inode.type === 'directory') walk(child);
      else out.push(child);
    }
  };
  walk(dir);
  return out;
}

function displayTree(vfs: SysctlFiles, opts: SysctlOptions, dir: string): SysctlResult {
  const lines: string[] = [];
  for (const path of collectLeaves(vfs, dir)) {
    const value = readValue(vfs, path);
    if (value === null) continue;
    const line = renderLeaf(opts, keyForPath(path), value);
    if (line !== null) lines.push(line);
  }
  return { output: lines.join('\n'), exitCode: 0 };
}

function cannotStat(path: string): SysctlResult {
  return { output: '', exitCode: 1, stderr: `sysctl: cannot stat ${path}: No such file or directory` };
}

function readKey(vfs: SysctlFiles, opts: SysctlOptions, key: string): SysctlResult {
  const path = pathForKey(key);
  if (vfs.listDirectory(path)) return displayTree(vfs, opts, path);
  const value = readValue(vfs, path);
  if (value === null) {
    if (opts.ignoreErrors) return { output: '', exitCode: 0 };
    return cannotStat(path);
  }
  const line = renderLeaf(opts, key, value);
  return { output: line ?? '', exitCode: 0 };
}

export type ParameterRefusal = 'ENOENT' | 'EISDIR' | 'EACCES' | 'EINVAL' | 'EPERM';

export function writeKernelParameter(vfs: SysctlFiles, path: string, value: string, privileged: boolean): ParameterRefusal | null {
  if (!vfs.exists(path)) return 'ENOENT';
  if (vfs.listDirectory(path)) return 'EISDIR';
  if (!privileged) return 'EACCES';
  const hasWriter = vfs.hasWriter(path);
  const written = vfs.writeFile(path, `${value}\n`, 0, 0, 0o022);
  if (hasWriter) return written ? null : 'EINVAL';
  return written && readValue(vfs, path) === value ? null : 'EPERM';
}

function writeKey(vfs: SysctlFiles, opts: SysctlOptions, key: string, value: string): SysctlResult {
  const path = pathForKey(key);
  const failed = (stderr: string): SysctlResult => ({ output: '', exitCode: 1, stderr });
  switch (writeKernelParameter(vfs, path, value, opts.unprivileged !== true)) {
    case 'ENOENT': return opts.ignoreErrors ? { output: '', exitCode: 0 } : cannotStat(path);
    case 'EISDIR': return failed(`sysctl: setting key "${key}": Is a directory`);
    case 'EACCES': {
      const refusal = `sysctl: permission denied on key "${key}"`;
      return opts.ignoreErrors ? { output: '', exitCode: 0, stderr: `${refusal}, ignoring` } : failed(refusal);
    }
    case 'EINVAL': return failed(`sysctl: setting key "${key}": Invalid argument`);
    case 'EPERM': return failed(`sysctl: setting key "${key}": Operation not permitted`);
  }

  if (opts.quiet) return { output: '', exitCode: 0 };
  const shown = readValue(vfs, path) ?? value;
  return { output: renderLeaf(opts, key, shown) ?? '', exitCode: 0 };
}

function preload(vfs: SysctlFiles, opts: SysctlOptions, pattern: string, cwd: string, stdin = ''): SysctlResult {
  const outputs: string[] = [];
  const errors: string[] = [];
  let failed = false;
  let number = 0;
  for (const file of vfs.globExpand(pattern, cwd, { noCheck: true, marksDirectories: true })) {
    const path = vfs.normalizePath(file, cwd);
    const text = file === '-' ? stdin : vfs.readFile(path);
    if (text === null) {
      failed = true;
      errors.push(`sysctl: cannot open "${file}": ${vfs.readRefusal(path) ?? vfs.absenceOf(path)}`);
      break;
    }
    for (const line of text.replace(/\n$/, '').split('\n')) {
      number++;
      let key = line.trim();
      if (key.length < 2 || key.startsWith('#') || key.startsWith(';')) continue;
      const eq = key.indexOf('=');
      const value = eq < 0 ? '' : key.slice(eq + 1).trim();
      if (value === '') {
        if (eq >= 0 || !key.startsWith('-')) errors.push(`sysctl: ${file}(${number}): invalid syntax, continuing...`);
        continue;
      }
      let ignore = opts.ignoreErrors;
      key = key.slice(0, eq).trim();
      if (key.startsWith('-')) { ignore = true; key = key.slice(1); }
      if (opts.pattern && !new RegExp(opts.pattern).test(key)) continue;
      const r = writeKey(vfs, { ...opts, ignoreErrors: ignore }, key, value);
      if (r.output) outputs.push(r.output);
      if (r.stderr) errors.push(r.stderr);
      if (r.exitCode !== 0) failed = true;
    }
  }
  return {
    output: outputs.join('\n'),
    exitCode: failed ? 1 : 0,
    stderr: errors.join('\n') || undefined,
  };
}

function sysctlDirectoryFiles(vfs: SysctlFiles): string[] {
  const seen = new Map<string, string>();
  for (const dir of SYSTEM_DIRS) {
    for (const entry of vfs.listDirectory(dir) ?? []) {
      if (!entry.name.endsWith('.conf') || entry.name.length < 5) continue;
      if (!seen.has(entry.name)) seen.set(entry.name, `${dir}/${entry.name}`);
    }
  }
  return [...seen.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, path]) => path);
}

export function kernelParameters(vfs: SysctlFiles): Map<string, string> {
  const values = new Map<string, string>();
  for (const path of collectLeaves(vfs, PROC_SYS)) {
    const value = vfs.readFile(path);
    if (value !== null) values.set(path, value);
  }
  return values;
}

function preloadSystem(vfs: SysctlFiles, opts: SysctlOptions): SysctlResult {
  const files = sysctlDirectoryFiles(vfs);
  if (vfs.exists(DEFAULT_PRELOAD)) files.push(DEFAULT_PRELOAD);

  const outputs: string[] = [];
  const errors: string[] = [];
  let failed = false;
  for (const file of files) {
    if (!opts.quiet) outputs.push(`* Applying ${file} ...`);
    const r = preload(vfs, opts, file, '/');
    if (r.output) outputs.push(r.output);
    if (r.stderr) errors.push(r.stderr);
    if (r.exitCode !== 0) failed = true;
  }
  return {
    output: outputs.join('\n'),
    exitCode: failed ? 1 : 0,
    stderr: errors.join('\n') || undefined,
  };
}

function joined(results: readonly SysctlResult[]): SysctlResult {
  return {
    output: results.map((result) => result.output).filter(Boolean).join('\n'),
    exitCode: results.some((result) => result.exitCode !== 0) ? 1 : 0,
    stderr: results.map((result) => result.stderr).filter(Boolean).join('\n') || undefined,
  };
}

function execute(ctx: LinuxCommandContext, args: string[], stdin?: string): SysctlResult {
  const vfs = ctx.executor.vfs;
  const opts = { ...parseArgs(args), unprivileged: ctx.executor.userMgr.currentUid !== 0 };
  if (opts.system) return preloadSystem(vfs, opts);
  if (opts.all) return displayTree(vfs, opts, PROC_SYS);
  if (opts.preloads) {
    const given = [...(opts.attachedFile === null ? [] : [opts.attachedFile]), ...opts.params];
    return joined((given.length === 0 ? [DEFAULT_PRELOAD] : given).map((file) => preload(vfs, opts, file, ctx.executor.getCwd(), stdin)));
  }

  const results: SysctlResult[] = [];
  for (let i = 0; i < opts.params.length; i++) {
    const param = opts.params[i];
    const eq = param.indexOf('=');
    if (eq === -1) {
      if (opts.write) continue;
      results.push(readKey(vfs, opts, param));
      continue;
    }
    const key = param.slice(0, eq);
    let value = param.slice(eq + 1).replace(/^["']|["']$/g, '');
    if (key === 'net.ipv4.ip_local_port_range' && !/\s/.test(value) && /^\d+$/.test(opts.params[i + 1] ?? '')) {
      value = `${value} ${opts.params[++i]}`;
    }
    results.push(writeKey(vfs, opts, key, value));
  }

  return joined(results);
}

export const sysctlCommand: LinuxCommand = {
  name: 'sysctl',
  needsNetworkContext: true,
  manSection: 8,
  usage: 'sysctl [options] [variable[=value] ...]',
  help:
    'Configure kernel parameters at runtime.\n\n' +
    'OPTIONS\n' +
    '  -a, --all       display all variables\n' +
    '  -e, --ignore    ignore unknown variables errors\n' +
    '  -N, --names     print variable names without values\n' +
    '  -n, --values    print only values of the given variable(s)\n' +
    '  -p, --load[=<file>]  read values from file\n' +
    '      --system    read values from all system directories\n' +
    '  -q, --quiet     do not echo variable set\n' +
    '  -r, --pattern <expression>\n' +
    '                  select setting that match expression\n' +
    '  -w, --write     enable writing a value to variable\n\n' +
    'Every variable under /proc/sys is readable; writing one needs a\n' +
    'parameter this build backs with real state.',

  complete(ctx: LinuxCommandContext, args: string[]): string[] {
    const partial = args[args.length - 1] ?? '';
    if (partial.startsWith('-')) {
      return ['-a', '-e', '-N', '-n', '-p', '-q', '-r', '-w', '--system']
        .filter(f => f.startsWith(partial));
    }
    return collectLeaves(ctx.executor.vfs, PROC_SYS)
      .map(keyForPath)
      .filter(k => k.startsWith(partial));
  },

  run(ctx: LinuxCommandContext, args: string[], stdin?: string): string {
    const r = execute(ctx, args, stdin);
    return r.stderr ? [r.output, r.stderr].filter(Boolean).join('\n') : r.output;
  },

  runWithStatusSync(ctx: LinuxCommandContext, args: string[], stdin?: string): SysctlResult {
    return execute(ctx, args, stdin);
  },
};

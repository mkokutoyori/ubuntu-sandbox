import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { strerror, type Errno } from '@/network/core/Errno';
import { Streams } from '../../coreutils/CoreutilsKit';
import {
  capabilitiesFromText, capabilitiesToText, capabilityStatesDiffer, fileCapabilitiesToState, stateToFileCapabilities,
  KERNEL_CAPABILITY_COUNT, type FileCapabilitySet,
} from '../../security/FileCapabilities';

const GETCAP_USAGE = 'usage: getcap [-v] [-r] [-h] [-n] <filename> [<filename> ...]\n\n\tdisplays the capabilities on the queried file(s).\n';
const SETCAP_USAGE = 'usage: setcap [-q] [-v] [-n <rootid>] (-r|-|<caps>) <filename> [ ... (-r|-|<capsN>) <filenameN> ]\n\n Note <filename> must be a regular (non-symlink) file.\n';
const XATTRLESS_FILESYSTEMS = new Set(['proc']);

interface ToolRun { output: string; stderr: string; interleaved: string; exitCode: number }

function finished(streams: Streams, exitCode: number): ToolRun {
  const run = streams.result();
  const chomp = (text: string) => text.replace(/\n$/, '');
  return { output: chomp(run.stdout), stderr: chomp(run.stderr), interleaved: chomp(run.interleaved), exitCode };
}

function absolute(ctx: LinuxCommandContext, name: string): string {
  return ctx.executor.vfs.normalizePath(name, ctx.executor.getCwd());
}

function readCapabilities(ctx: LinuxCommandContext, name: string): FileCapabilitySet | Errno {
  const path = absolute(ctx, name);
  const mount = ctx.executor.mountTable.resolve(path);
  if (mount !== undefined && XATTRLESS_FILESYSTEMS.has(mount.fstype)) return 'EOPNOTSUPP';
  if (ctx.executor.vfs.resolveInode(path) === null) return 'ENOENT';
  return ctx.executor.vfs.fileCapabilitiesOf(path) ?? 'ENODATA';
}

function runGetcap(ctx: LinuxCommandContext, args: string[]): ToolRun {
  const streams = new Streams();
  let verbose = false;
  let recursive = false;
  const operands: string[] = [];
  let ended = false;
  for (const arg of args) {
    if (!ended && arg === '--') { ended = true; continue; }
    if (!ended && arg.length > 1 && arg.startsWith('-')) {
      for (const c of arg.slice(1)) {
        if (c === 'r') recursive = true;
        else if (c === 'v') verbose = true;
        else if (c === 'n') continue;
        else { streams.stderr(GETCAP_USAGE); return finished(streams, 1); }
      }
      continue;
    }
    operands.push(arg);
  }
  if (operands.length === 0) { streams.stderr(GETCAP_USAGE); return finished(streams, 1); }
  const vfs = ctx.executor.vfs;
  const show = (name: string, regular: boolean): void => {
    if (!regular) { if (verbose) streams.stdout(`${name} (Not a regular file)\n`); return; }
    const caps = readCapabilities(ctx, name);
    if (typeof caps === 'string') {
      if (caps !== 'ENODATA') streams.stderr(`Failed to get capabilities of file '${name}' (${strerror(caps)})\n`);
      else if (verbose) streams.stdout(`${name}\n`);
      return;
    }
    streams.stdout(`${name} ${capabilitiesToText(fileCapabilitiesToState(caps))}\n`);
  };
  const walk = (name: string): void => {
    const node = vfs.resolveInode(absolute(ctx, name), false);
    if (node === null) return;
    show(name, node.type === 'file');
    if (node.type !== 'directory') return;
    for (const entry of vfs.listDirectory(absolute(ctx, name)) ?? []) {
      if (entry.name === '.' || entry.name === '..') continue;
      walk(name.endsWith('/') ? `${name}${entry.name}` : `${name}/${entry.name}`);
    }
  };
  for (const name of operands) {
    const node = vfs.resolveInode(absolute(ctx, name), false);
    if (node === null) { streams.stderr(`${name} (${vfs.absenceOf(absolute(ctx, name))})\n`); continue; }
    if (recursive) walk(name);
    else show(name, node.type === 'file');
  }
  return finished(streams, 0);
}

function runSetcap(ctx: LinuxCommandContext, args: string[], stdin: string | undefined): ToolRun {
  const streams = new Streams();
  const usage = (): ToolRun => { streams.stderr(SETCAP_USAGE); return finished(streams, 1); };
  if (args.length < 2) return usage();
  const root = ctx.executor.userMgr.currentUid === 0;
  const vfs = ctx.executor.vfs;
  let quiet = false;
  let verify = false;
  let raised = false;
  let i = 0;
  while (i < args.length) {
    const arg = args[i++];
    if (arg === '-q') { quiet = true; continue; }
    if (arg === '-v') { verify = true; continue; }
    if (arg === '-n') {
      if (i >= args.length) { streams.stderr('usage: .. -n <rootid> .. - rootid!=0 file caps'); return finished(streams, 1); }
      const rootid = Number.parseInt(args[i++], 10);
      if (!Number.isFinite(rootid) || rootid + 1 < 2) { streams.stderr(`invalid rootid!=0 of '${args[i - 1]}'`); return finished(streams, 1); }
      continue;
    }
    let requested: FileCapabilitySet | null = null;
    let state = null as ReturnType<typeof capabilitiesFromText>;
    if (arg !== '-r') {
      let text = arg;
      if (arg === '-') {
        if (!quiet) streams.stderr('Please enter caps for file [empty line to end]:\n');
        text = (stdin ?? '').split('\n')[0] ?? '';
        if (text === '') return usage();
      }
      state = capabilitiesFromText(text);
      if (state === null) { streams.stderr('fatal error: Invalid argument\n'); return usage(); }
    }
    if (i >= args.length) return usage();
    const name = args[i++];
    const path = absolute(ctx, name);
    if (verify) {
      const wanted = state ?? { effective: 0n, permitted: 0n, inheritable: 0n };
      const current = vfs.fileCapabilitiesOf(path);
      const onFile = current === null ? { effective: 0n, permitted: 0n, inheritable: 0n } : fileCapabilitiesToState(current);
      const differs = capabilityStatesDiffer(onFile, wanted);
      if (differs.permitted || differs.inheritable || differs.effective) {
        if (!quiet) streams.stdout(`${name} differs in [${differs.permitted ? 'p' : ''}${differs.inheritable ? 'i' : ''}${differs.effective ? 'e' : ''}]\n`);
        return finished(streams, 1);
      }
      if (!quiet) streams.stdout(`${name}: OK\n`);
      continue;
    }
    if (!raised) {
      if (!root) { streams.stderr('unable to set CAP_SETFCAP effective capability: Operation not permitted\n'); return finished(streams, 1); }
      raised = true;
    }
    let failure: Errno | null = null;
    const node = vfs.resolveInode(path, false);
    if (node === null) failure = 'ENOENT';
    else if (node.type !== 'file') failure = 'EINVAL';
    else if (state !== null) {
      const encoded = stateToFileCapabilities(state);
      if (encoded === 'EINVAL') failure = 'EINVAL';
      else requested = encoded;
    }
    if (failure === null) failure = vfs.setFileCapabilities(path, requested);
    if (failure !== null) {
      let explained = false;
      if (state !== null) {
        for (let cap = 0; cap < KERNEL_CAPABILITY_COUNT; cap++) {
          const mask = 1n << BigInt(cap);
          const permittedOrInheritable = ((state.permitted | state.inheritable) & mask) !== 0n;
          if (permittedOrInheritable !== ((state.effective & mask) !== 0n)) {
            streams.stderr('NOTE: Under Linux, effective file capabilities must either be empty, or\n      exactly match the union of selected permitted and inheritable bits.\n');
            explained = true;
            break;
          }
        }
      }
      streams.stderr(`Failed to set capabilities on file \`${name}' (${strerror(failure)})\n`);
      if (!explained) return usage();
    }
  }
  return finished(streams, 0);
}

export const getcapCommand: LinuxCommand = {
  name: 'getcap',
  needsNetworkContext: true,
  binaryPath: '/usr/sbin/getcap',
  package: 'libcap2-bin',
  manSection: 8,
  usage: 'getcap [-v] [-r] [-h] [-n] <filename> [<filename> ...]',
  help: 'Examine file capabilities.',
  options: [
    { flag: '-r', description: 'Enable recursive search.' },
    { flag: '-v', description: 'Display all searched entries, even if they have no file-capabilities.' },
    { flag: '-n', description: 'Print the user namespace root user ID value of the file capabilities.' },
  ],
  run(ctx: LinuxCommandContext, args: string[]): string {
    return runGetcap(ctx, args).interleaved;
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[]) {
    return runGetcap(ctx, args);
  },
};

export const setcapCommand: LinuxCommand = {
  name: 'setcap',
  needsNetworkContext: true,
  binaryPath: '/usr/sbin/setcap',
  package: 'libcap2-bin',
  manSection: 8,
  readsStdin: true,
  usage: 'setcap [-q] [-v] [-n <rootid>] (-r|-|<caps>) <filename> [ ... (-r|-|<capsN>) <filenameN> ]',
  help: 'Set file capabilities.',
  options: [
    { flag: '-q', description: 'Be quiet.' },
    { flag: '-v', description: 'Verify that the specified capabilities are currently associated with the file.' },
    { flag: '-r', description: 'Remove the capability set from the file.' },
    { flag: '-n', description: 'Set the file capability for use only in a user namespace with this root user ID owner.' },
  ],
  run(ctx: LinuxCommandContext, args: string[], stdin?: string): string {
    return runSetcap(ctx, args, stdin).interleaved;
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[], stdin?: string) {
    return runSetcap(ctx, args, stdin);
  },
};

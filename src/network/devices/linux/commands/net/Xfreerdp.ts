import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { commandResultOf } from '../ToolOutputShape';
import { namesLocalDisplay } from '../../LocalDisplay';
import { kernelHostname } from '../../KernelHostname';
import { emit, outputOf } from '../../kerberos/Krb5ToolOutput';
import { runXfreerdp, type XfreerdpHost, type XfreerdpOutcome } from '@/network/freerdp/Xfreerdp';
import type { FreeRdpTerminal } from '@/network/freerdp/FreeRdpLog';
import { FREERDP_OPTIONS } from '@/network/freerdp/FreeRdpOptions';
import { RdpClientConnection } from '@/network/devices/windows/server/rdp/RdpClient';

const TRUST_STORE_DIRECTORY = 'freerdp';
const TRUST_STORE_FILE = 'known_hosts2';

export function xfreerdpHost(ctx: LinuxCommandContext, terminalEnvironment?: ReadonlyMap<string, string>): XfreerdpHost {
  const { executor } = ctx;
  const { vfs, userMgr } = executor;
  const environment = new Map(terminalEnvironment ?? executor.exportedEnvironment());
  const absolute = (path: string): string => vfs.normalizePath(path, executor.getCwd());
  const home = environment.get('HOME') ?? userMgr.getUser(userMgr.currentUser)?.home ?? '/';
  const directory = `${environment.get('XDG_CONFIG_HOME') ?? `${home}/.config`}/${TRUST_STORE_DIRECTORY}`;
  const path = `${directory}/${TRUST_STORE_FILE}`;
  return {
    processId: executor.currentPid(),
    loginName: userMgr.currentUser,
    hostname: kernelHostname(vfs).split('.')[0],
    trustAnchors: ctx.tlsTrustAnchors,
    trustStore: {
      path,
      read: () => vfs.readFile(path),
      write: (content) => {
        vfs.mkdirp(directory, 0o700, userMgr.currentUid, userMgr.currentGid);
        vfs.writeFile(path, content, userMgr.currentUid, userMgr.currentGid, 0o022);
      },
    },
    display: () => {
      const name = environment.get('DISPLAY') ?? '';
      return { name, opens: !ctx.profile.isServer && namesLocalDisplay(name) };
    },
    now: () => executor.simulatedDate(),
    readFile: (file) => vfs.readFile(absolute(file)),
    resolveHost: async (name) => (await ctx.net.resolveHostname(name))?.toString() ?? null,
    dial: async (address, port) => RdpClientConnection.dial(ctx.net.getTcpStack(), address, port),
  };
}

function pipedTerminal(stdin: string | undefined, readsPasswordFromStdin: boolean, write: FreeRdpTerminal['write']): FreeRdpTerminal {
  const lines = stdin === undefined || stdin === '' ? [] : stdin.replace(/\n$/, '').split('\n');
  const next = async (prompt: string): Promise<string | null> => {
    write(1, prompt);
    return lines.shift() ?? null;
  };
  return { write, readLine: next, readSecret: async (prompt) => (readsPasswordFromStdin ? next(prompt) : null) };
}

const FROM_STDIN = /^(?:\/|--?)from-stdin(?::|$)/;

async function run(ctx: LinuxCommandContext, args: string[], stdin?: string) {
  const out = outputOf();
  const terminal = pipedTerminal(stdin, args.some((argument) => FROM_STDIN.test(argument)), (fd, text) => emit(out, fd === 1 ? 'stdout' : 'stderr', text));
  const outcome = await runXfreerdp(xfreerdpHost(ctx), args, terminal);
  outcome.session?.desktop.close();
  out.exitCode = outcome.exitCode;
  return commandResultOf(out);
}

export function runXfreerdpOn(
  ctx: LinuxCommandContext, args: readonly string[], terminal: FreeRdpTerminal, terminalEnvironment?: ReadonlyMap<string, string>,
): Promise<XfreerdpOutcome> {
  return runXfreerdp(xfreerdpHost(ctx, terminalEnvironment), args, terminal);
}

export const xfreerdpCommand: LinuxCommand = {
  name: 'xfreerdp',
  package: 'freerdp2-x11',
  needsNetworkContext: true,
  readsStdin: true,
  opensWireSession: true,
  manSection: 1,
  complete: makeArgCompleter({ flags: FREERDP_OPTIONS.map(({ name, kinds }) => `${kinds.includes('toggle') ? '+' : '/'}${name}`) }),
  usage: 'xfreerdp [file] [options] [/v:<server>[:port]]',
  help: 'FreeRDP X11 client',
  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    return (await run(ctx, args, stdin)).output;
  },
  runWithStatus: run,
};

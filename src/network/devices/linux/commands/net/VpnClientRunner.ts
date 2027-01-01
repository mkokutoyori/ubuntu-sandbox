import { SubnetMask } from '@/network/core/types';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { listenForInterruption } from '../CommandInterruption';
import type { TextFile } from '../../openfortivpn/VpnResolvConf';
import { RESOLV_CONF_PATH } from '../../openfortivpn/VpnResolvConf';
import type { KernelRoute, RouteControl } from '../../openfortivpn/VpnRoutes';
import { typedAnswers, VpnDaemon, vpnTerminal, type ReadyVpnClient, type VpnProcess } from '@/network/sslvpn/VpnClientProcess';

const MAIN_TABLE = 254;

export interface VpnCommandResult {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
}

export interface VpnConsole {
  readonly terminal: boolean;
  readonly line: (text: string) => void;
  readonly syslog: (message: string, priority: string) => void;
}

export interface VpnClientProgram {
  readonly name: string;
  prepare(ctx: LinuxCommandContext, args: readonly string[], console: VpnConsole): ReadyVpnClient | VpnCommandResult;
}

const isReady = (prepared: ReadyVpnClient | VpnCommandResult): prepared is ReadyVpnClient => 'open' in prepared;
const isDefault = (route: KernelRoute): boolean => route.mask.toCIDR() === 0;
const joined = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');

export function routeControlOf({ net }: LinuxCommandContext): RouteControl {
  return {
    list: () => net.getRoutingTable().map(({ network, mask, nextHop, iface, metric }) => ({ network, mask, gateway: nextHop, iface, metric })),
    add: ({ network, mask, gateway, iface, metric }) => {
      const added = gateway === null ? net.addDeviceRoute(network, mask, iface, metric)
        : isDefault({ network, mask, gateway, iface, metric }) ? net.addDefaultRouteEntry(gateway, metric, 'add')
          : net.addStaticRoute(network, mask, gateway, metric);
      if (added) net.stampRoute(MAIN_TABLE, network, mask, { protocol: 'boot' });
      return added;
    },
    remove: (route) => (isDefault(route) && route.gateway !== null
      ? net.removeDefaultRouteEntry({ metric: route.metric })
      : net.removeRoute(route.network, new SubnetMask(route.mask.toString()), { iface: route.iface })),
  };
}

export function readFileOf({ executor }: LinuxCommandContext): (path: string) => string | null {
  return (path) => executor.vfs.readFile(executor.vfs.normalizePath(path, executor.getCwd()));
}

export function resolvConfOf(ctx: LinuxCommandContext): TextFile {
  return { read: () => readFileOf(ctx)(RESOLV_CONF_PATH), write: (content) => { ctx.executor.vfs.writeFile(RESOLV_CONF_PATH, content, 0, 0, 0o022); } };
}

interface ProcessOwner { readonly user: string; readonly uid: number; readonly gid: number; readonly ppid: number }

const ownerNow = ({ executor }: LinuxCommandContext): ProcessOwner => ({ user: executor.userMgr.currentUser, uid: executor.userMgr.currentUid, gid: 0, ppid: executor.currentPid() });

function processOf({ executor }: LinuxCommandContext, title: string, owner: ProcessOwner, own: number | null): VpnProcess {
  const { processMgr } = executor;
  const pid = own ?? processMgr.spawn({ command: title, ...owner }).pid;
  return {
    pid, whenKilled: (listener) => processMgr.whenKilled(pid, listener), after: (milliseconds, run) => { executor.scheduleAfter(milliseconds, run); },
    exit: (exitCode) => { if (own === null && processMgr.get(pid)) processMgr.exit(pid, exitCode); },
  };
}

function consoleOf(ctx: LinuxCommandContext, name: string, terminal: boolean, line: (text: string) => void): VpnConsole {
  return { terminal, line, syslog: (message, priority) => { ctx.executor.logMgr.logDaemon(name, message, ctx.executor.currentPid(), undefined, priority); } };
}

function terminalSession(ctx: LinuxCommandContext, program: VpnClientProgram, args: readonly string[]): VpnCommandResult {
  const owner = ownerNow(ctx);
  const session = vpnTerminal((line) => program.prepare(ctx, args, consoleOf(ctx, program.name, true, line)), isReady, (title) => processOf(ctx, title, owner, null), owner.uid === 0);
  if ('refusal' in session) return { ...session.refusal, output: session.refusal.output + joined(session.early) };
  ctx.executor.offerInteractive(session.handoff);
  return { output: joined(session.early), exitCode: 0 };
}

export async function runVpnProgram(ctx: LinuxCommandContext, program: VpnClientProgram, args: readonly string[], stdin?: string): Promise<VpnCommandResult> {
  const { executor } = ctx;
  if (executor.interactiveTerminal && stdin === undefined && ctx.outputPiped !== true) return terminalSession(ctx, program, args);
  const pid = executor.currentPid();
  const held = executor.isBackgroundJob(pid) || ctx.supervised === true;
  const asRoot = executor.userMgr.currentUid === 0;
  const lines: string[] = [];
  let live = false;
  const unit = executor.processMgr.get(pid)?.serviceName;
  const ready = program.prepare(ctx, args, consoleOf(ctx, program.name, false, (line) => {
    if (!live) lines.push(line);
    else if (unit !== undefined) executor.logMgr.logDaemon(program.name, line, pid, unit);
    else if (held) executor.emitLateStdout(pid, `${line}\n`);
  }));
  if (!isReady(ready)) return { ...ready, output: ready.output + joined(lines) };
  const ask = typedAnswers(stdin, (prompt) => { lines.push(prompt); });
  if (ready.secret !== undefined) ready.secret.keep(await ask(ready.secret.prompt, true) ?? '');
  if (!ready.mayRun(asRoot)) return { output: joined(lines), exitCode: 1 };
  const daemon = new VpnDaemon(processOf(ctx, ready.title, ownerNow(ctx), held || unit !== undefined ? pid : null), ready, ask);
  let status = 0;
  daemon.onEnd((exitCode) => { status = exitCode; });
  const established = await daemon.start();
  if (established && unit !== undefined) {
    executor.holdUnitProgram(pid, new Promise((resolve) => daemon.onEnd((exitCode) => resolve({ output: '', exitCode }))));
  }
  if (!established || !held) {
    live = true;
    return { output: joined(lines), exitCode: established ? 0 : status };
  }
  const interruption = listenForInterruption(ctx);
  return new Promise((resolve) => {
    if (executor.isBackgroundJob(pid)) {
      executor.emitLateStdout(pid, joined(lines));
      lines.length = 0;
      live = true;
      executor.announceBackgroundRunning(pid);
    }
    daemon.onEnd((exitCode) => {
      interruption.release();
      resolve({ output: live ? '' : joined(lines), exitCode });
    });
  });
}

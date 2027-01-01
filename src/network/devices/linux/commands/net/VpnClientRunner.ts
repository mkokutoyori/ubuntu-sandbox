import { SubnetMask } from '@/network/core/types';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { listenForInterruption } from '../CommandInterruption';
import type { TextFile } from '../../openfortivpn/VpnResolvConf';
import { RESOLV_CONF_PATH } from '../../openfortivpn/VpnResolvConf';
import type { KernelRoute, RouteControl } from '../../openfortivpn/VpnRoutes';
import type { VpnClientHandoff } from '../../InteractiveHandoff';

const MAIN_TABLE = 254;
const INTERRUPTED = 130;

export interface VpnCommandResult {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
}

export interface VpnClientRun {
  run(): Promise<boolean>;
  stop(signalled: boolean): void;
  onEnd(listener: (exitCode: number) => void): void;
}

export type AskUser = (prompt: string, hidden: boolean) => Promise<string>;

export interface VpnConsole {
  readonly terminal: boolean;
  readonly line: (text: string) => void;
  readonly syslog: (message: string, priority: string) => void;
}

export interface ReadyVpnClient {
  readonly title: string;
  readonly persistSeconds: number;
  readonly secret?: { readonly prompt: string; readonly keep: (secret: string) => void };
  readonly failureCode?: () => number;
  readonly detaches?: boolean;
  mayRun(asRoot: boolean): boolean;
  open(pid: number, ask: AskUser): VpnClientRun;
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

class VpnDaemon {
  private readonly pid: number;
  private readonly releaseSignals: () => void;
  private readonly endListeners = new Set<(exitCode: number) => void>();
  private current: VpnClientRun | null = null;
  private signalled = false;
  private hasEnded = false;

  constructor(private readonly ctx: LinuxCommandContext, private readonly ready: ReadyVpnClient, private readonly ask: AskUser, owner: ProcessOwner, private readonly own: number | null) {
    const { processMgr } = ctx.executor;
    this.pid = own ?? processMgr.spawn({ command: ready.title, ...owner }).pid;
    this.releaseSignals = processMgr.whenKilled(this.pid, () => this.stop());
  }

  onEnd(listener: (exitCode: number) => void): void { this.endListeners.add(listener); }

  async start(): Promise<boolean> {
    const client = this.ready.open(this.pid, this.ask);
    this.current = client;
    client.onEnd((exitCode) => this.ended(exitCode));
    const established = await client.run();
    if (!established) this.ended(this.ready.failureCode?.() ?? 1);
    return established;
  }

  stop(): void {
    this.signalled = true;
    this.current?.stop(true);
  }

  private ended(exitCode: number): void {
    if (this.hasEnded) return;
    const { persistSeconds } = this.ready;
    if (persistSeconds > 0 && !this.signalled) {
      this.ctx.executor.scheduleAfter(persistSeconds * 1000, () => { if (!this.signalled) void this.start(); });
      return;
    }
    this.hasEnded = true;
    this.releaseSignals();
    const { processMgr } = this.ctx.executor;
    if (this.own === null && processMgr.get(this.pid)) processMgr.exit(this.pid, exitCode);
    for (const listener of this.endListeners) listener(exitCode);
  }
}

function consoleOf(ctx: LinuxCommandContext, name: string, terminal: boolean, line: (text: string) => void): VpnConsole {
  return { terminal, line, syslog: (message, priority) => { ctx.executor.logMgr.logDaemon(name, message, ctx.executor.currentPid(), undefined, priority); } };
}

function terminalSession(ctx: LinuxCommandContext, program: VpnClientProgram, args: readonly string[]): VpnCommandResult {
  const lineListeners = new Set<(line: string) => void>();
  const endListeners = new Set<(exitCode: number) => void>();
  const questionListeners = new Set<(prompt: string, hidden: boolean) => void>();
  const early: string[] = [];
  const ready = program.prepare(ctx, args, consoleOf(ctx, program.name, true, (line) => {
    if (lineListeners.size === 0) early.push(line);
    for (const listener of lineListeners) listener(line);
  }));
  if (!isReady(ready)) return { ...ready, output: ready.output + joined(early) };
  let settle: ((answer: string) => void) | null = null;
  let daemon: VpnDaemon | null = null;
  let detached = false;
  const finish = (exitCode: number): void => { if (!detached) for (const listener of endListeners) listener(exitCode); };
  const ask: AskUser = (prompt, hidden) => new Promise((resolve) => {
    settle = resolve;
    for (const listener of questionListeners) listener(prompt, hidden);
  });
  const owner = ownerNow(ctx);
  const asRoot = owner.uid === 0;
  const connect = (): void => {
    if (!ready.mayRun(asRoot)) { finish(1); return; }
    daemon = new VpnDaemon(ctx, ready, ask, owner, null);
    daemon.onEnd(finish);
    void daemon.start().then((established) => { if (established && ready.detaches === true) { finish(0); detached = true; } });
  };
  const handoff: VpnClientHandoff = {
    kind: 'vpn-client',
    onQuestion: (listener) => { questionListeners.add(listener); },
    onLine: (listener) => { lineListeners.add(listener); },
    onEnd: (listener) => { endListeners.add(listener); },
    start: () => {
      if (ready.secret === undefined) { connect(); return; }
      const { prompt, keep } = ready.secret;
      void ask(prompt, true).then((secret) => { keep(secret); connect(); });
    },
    answer: (typed) => {
      const resolve = settle;
      settle = null;
      resolve?.(typed);
    },
    interrupt: () => {
      if (detached) return;
      if (daemon === null) finish(INTERRUPTED);
      else daemon.stop();
    },
  };
  ctx.executor.offerInteractive(handoff);
  return { output: joined(early), exitCode: 0 };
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
  const typed = (stdin ?? '').split('\n');
  const ask: AskUser = async (prompt) => {
    lines.push(prompt);
    return typed.shift() ?? '';
  };
  if (ready.secret !== undefined) ready.secret.keep(await ask(ready.secret.prompt, true));
  if (!ready.mayRun(asRoot)) return { output: joined(lines), exitCode: 1 };
  const daemon = new VpnDaemon(ctx, ready, ask, ownerNow(ctx), held || unit !== undefined ? pid : null);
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

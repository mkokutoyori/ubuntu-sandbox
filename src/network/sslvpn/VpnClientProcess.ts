import type { VpnClientHandoff } from '@/network/devices/linux/InteractiveHandoff';

const INTERRUPTED = 130;

export interface VpnClientRun {
  run(): Promise<boolean>;
  stop(signalled: boolean): void;
  onEnd(listener: (exitCode: number) => void): void;
}

export type AskUser = (prompt: string, hidden: boolean) => Promise<string | null>;

export interface ReadyVpnClient {
  readonly title: string;
  readonly persistSeconds: number;
  readonly secret?: { readonly prompt: string; readonly keep: (secret: string) => void };
  readonly failureCode?: () => number;
  readonly detaches?: boolean;
  mayRun(asRoot: boolean): boolean;
  open(pid: number, ask: AskUser): VpnClientRun;
}

export interface VpnProcess {
  readonly pid: number;
  whenKilled(listener: () => void): () => void;
  exit(exitCode: number): void;
  after(milliseconds: number, run: () => void): void;
}

export class VpnDaemon {
  private readonly releaseSignals: () => void;
  private readonly endListeners = new Set<(exitCode: number) => void>();
  private current: VpnClientRun | null = null;
  private signalled = false;
  private hasEnded = false;

  constructor(private readonly process: VpnProcess, private readonly ready: ReadyVpnClient, private readonly ask: AskUser) {
    this.releaseSignals = process.whenKilled(() => this.stop());
  }

  onEnd(listener: (exitCode: number) => void): void { this.endListeners.add(listener); }

  async start(): Promise<boolean> {
    const client = this.ready.open(this.process.pid, this.ask);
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
      this.process.after(persistSeconds * 1000, () => { if (!this.signalled) void this.start(); });
      return;
    }
    this.hasEnded = true;
    this.releaseSignals();
    this.process.exit(exitCode);
    for (const listener of this.endListeners) listener(exitCode);
  }
}

export interface VpnTerminal {
  readonly handoff: VpnClientHandoff;
  readonly early: readonly string[];
}

export function vpnTerminal<Refusal>(
  prepare: (line: (text: string) => void) => ReadyVpnClient | Refusal, isReady: (prepared: ReadyVpnClient | Refusal) => prepared is ReadyVpnClient, spawn: (title: string) => VpnProcess, asRoot: boolean,
): VpnTerminal | { readonly refusal: Refusal; readonly early: readonly string[] } {
  const lineListeners = new Set<(line: string) => void>();
  const endListeners = new Set<(exitCode: number) => void>();
  const questionListeners = new Set<(prompt: string, hidden: boolean) => void>();
  const early: string[] = [];
  const ready = prepare((line) => {
    if (lineListeners.size === 0) early.push(line);
    for (const listener of lineListeners) listener(line);
  });
  if (!isReady(ready)) return { refusal: ready as Refusal, early };
  let settle: ((answer: string) => void) | null = null;
  let daemon: VpnDaemon | null = null;
  let detached = false;
  const finish = (exitCode: number): void => { if (!detached) for (const listener of endListeners) listener(exitCode); };
  const ask: AskUser = (prompt, hidden) => new Promise((resolve) => {
    settle = resolve;
    for (const listener of questionListeners) listener(prompt, hidden);
  });
  const connect = (): void => {
    if (!ready.mayRun(asRoot)) { finish(1); return; }
    daemon = new VpnDaemon(spawn(ready.title), ready, ask);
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
      void ask(prompt, true).then((secret) => { keep(secret ?? ''); connect(); });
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
  return { handoff, early };
}

export function typedAnswers(stdin: string | undefined, show: (prompt: string) => void): AskUser {
  const typed = (stdin ?? '').replace(/\r?\n$/, '').split('\n').filter((line, at) => at > 0 || line !== '' || (stdin ?? '') !== '');
  return async (prompt) => {
    show(prompt);
    return typed.shift() ?? null;
  };
}

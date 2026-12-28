import type { IPv4Packet } from '../../../core/types';
import type { IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import { EchoProber, summarizeEchoes, type EchoSample } from './EchoProber';

export type LinkMonitorProtocol = 'ping' | 'tcp-echo' | 'udp-echo' | 'http' | 'twamp';

export interface LinkMonitorConfig {
  readonly name: string;
  readonly srcintf: string;
  readonly servers: readonly string[];
  readonly protocol: LinkMonitorProtocol;
  readonly gatewayIp: string;
  readonly sourceIp: string;
  readonly port: number;
  readonly intervalMs: number;
  readonly failtime: number;
  readonly recoverytime: number;
  readonly probeCount: number;
  readonly updateStaticRoute: boolean;
  readonly updatePolicyRoute: boolean;
  readonly serviceDetection: boolean;
  readonly diffservcode: string;
  readonly classId: number;
  readonly status: boolean;
  readonly haPriority: number;
}

export interface LinkMonitorServerState {
  readonly server: string;
  readonly address: string | undefined;
  readonly alive: boolean;
  readonly sent: number;
  readonly received: number;
  readonly failures: number;
  readonly successes: number;
  readonly recent: readonly EchoSample[];
}

export interface LinkMonitorStatus {
  readonly config: LinkMonitorConfig;
  readonly createdAt: number;
  readonly alive: boolean;
  readonly sourceIp: string | undefined;
  readonly servers: readonly LinkMonitorServerState[];
}

export interface LinkMonitorDeps {
  readonly now: () => number;
  readonly scheduler: () => IScheduler;
  readonly send: (iface: string, packet: IPv4Packet, gateway: string) => void;
  readonly localIp: (iface: string) => string | undefined;
  readonly gatewayTowards: (address: string, iface: string) => string;
  readonly resolve: (server: string) => string | undefined;
  readonly onChange: (status: LinkMonitorStatus) => void;
  readonly probes: () => boolean;
}

const FIRST_ECHO_IDENTIFIER = 0x4000;
const UNSPECIFIED = '0.0.0.0';

interface Monitored {
  readonly config: LinkMonitorConfig;
  readonly createdAt: number;
  readonly servers: Map<string, LinkMonitorServerState>;
  alive: boolean;
  timer: symbol | undefined;
}

export class LinkMonitorTable {
  private readonly monitors = new Map<string, Monitored>();
  private readonly timers: TimerSet;
  private readonly echoes: EchoProber;

  constructor(private readonly deps: LinkMonitorDeps) {
    this.timers = new TimerSet(deps.scheduler);
    this.echoes = new EchoProber(deps.send, FIRST_ECHO_IDENTIFIER);
  }

  set(config: LinkMonitorConfig): void {
    const previous = this.monitors.get(config.name);
    if (previous?.timer !== undefined) this.timers.clear(previous.timer);
    const monitored: Monitored = {
      config: Object.freeze({ ...config }),
      createdAt: this.deps.now(),
      servers: new Map(config.servers.map(server => [server, freshServer(server)])),
      alive: true,
      timer: undefined,
    };
    this.monitors.set(config.name, monitored);
    if (config.status) monitored.timer = this.timers.setInterval(() => { this.round(monitored); }, config.intervalMs);
    if (previous?.alive === false) this.deps.onChange(this.statusOf(monitored));
  }

  remove(name: string): boolean {
    const monitored = this.monitors.get(name);
    if (monitored === undefined) return false;
    if (monitored.timer !== undefined) this.timers.clear(monitored.timer);
    this.monitors.delete(name);
    if (!monitored.alive) this.deps.onChange({ ...this.statusOf(monitored), alive: true });
    return true;
  }

  stop(): void { this.timers.clearAll(); }

  restart(): void {
    for (const monitored of this.monitors.values()) {
      for (const server of monitored.servers.keys()) monitored.servers.set(server, freshServer(server));
      if (monitored.alive) continue;
      monitored.alive = true;
      this.deps.onChange(this.statusOf(monitored));
    }
  }

  observeReply(packet: IPv4Packet): boolean { return this.echoes.observeReply(packet); }

  dead(): readonly LinkMonitorStatus[] {
    return [...this.monitors.values()].filter(monitored => !monitored.alive).map(monitored => this.statusOf(monitored));
  }

  statuses(): readonly LinkMonitorStatus[] {
    return [...this.monitors.values()].map(monitored => {
      if (monitored.config.status && [...monitored.servers.values()].every(server => server.sent === 0)) this.round(monitored);
      return this.statusOf(monitored);
    });
  }

  private round(monitored: Monitored): void {
    if (!this.deps.probes()) return;
    for (const state of [...monitored.servers.values()]) monitored.servers.set(state.server, this.probe(monitored.config, state));
    const alive = [...monitored.servers.values()].some(server => server.alive);
    if (alive === monitored.alive) return;
    monitored.alive = alive;
    this.deps.onChange(this.statusOf(monitored));
  }

  private probe(config: LinkMonitorConfig, state: LinkMonitorServerState): LinkMonitorServerState {
    const source = this.sourceOf(config);
    const address = this.deps.resolve(state.server);
    const sample: EchoSample = source === undefined || address === undefined
      ? { sentAtMs: 0, timeoutMs: 0, roundTripMs: undefined }
      : this.echo(config, source, address);
    const answered = sample.roundTripMs !== undefined;
    const failures = answered ? 0 : state.failures + 1;
    const successes = answered ? state.successes + 1 : 0;
    return {
      server: state.server,
      address,
      sent: state.sent + 1,
      received: state.received + (answered ? 1 : 0),
      failures,
      successes,
      alive: state.alive ? failures < config.failtime : successes >= config.recoverytime,
      recent: [...state.recent, sample].slice(-config.probeCount),
    };
  }

  private echo(config: LinkMonitorConfig, source: string, server: string): EchoSample {
    const gateway = config.gatewayIp === UNSPECIFIED ? this.deps.gatewayTowards(server, config.srcintf) : config.gatewayIp;
    const burst = this.echoes.burst({ iface: config.srcintf, gateway, source, server }, 1);
    burst.close();
    return burst.samples[0];
  }

  private sourceOf(config: LinkMonitorConfig): string | undefined {
    return config.sourceIp === UNSPECIFIED ? this.deps.localIp(config.srcintf) : config.sourceIp;
  }

  private statusOf(monitored: Monitored): LinkMonitorStatus {
    return {
      config: monitored.config, createdAt: monitored.createdAt, alive: monitored.alive,
      sourceIp: this.sourceOf(monitored.config), servers: [...monitored.servers.values()],
    };
  }
}

export function linkMonitorQuality(server: LinkMonitorServerState): {
  readonly lossPercent: number; readonly times: readonly number[]; readonly jitters: readonly number[];
} {
  const times = server.recent.flatMap(sample => (sample.roundTripMs === undefined ? [] : [sample.roundTripMs]));
  return {
    lossPercent: summarizeEchoes(server.recent).lossPercent,
    times,
    jitters: times.slice(1).map((time, index) => Math.abs(time - times[index])),
  };
}

function freshServer(server: string): LinkMonitorServerState {
  return { server, address: undefined, alive: true, sent: 0, received: 0, failures: 0, successes: 0, recent: [] };
}

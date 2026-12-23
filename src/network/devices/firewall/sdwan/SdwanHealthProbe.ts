import type { IPv4Packet } from '../../../core/types';
import { isValidIPv4 } from '../../../core/ip';
import {
  DEAD_LOSS_PERCENT,
  type SdwanHealthCheck, type SdwanHealthTransition,
  type SdwanMember, type SdwanTable,
} from './SdwanTable';
import { DnsProber } from '../health/DnsProber';
import { EchoProber, summarizeEchoes } from '../health/EchoProber';

export interface ProbeDeps {
  readonly send: (iface: string, packet: IPv4Packet, gateway: string) => void;
  readonly localIp: (iface: string) => string | undefined;
  readonly settle: () => Promise<void>;
  readonly dial?: (iface: string, server: string, port: number, request?: string, secure?: boolean) => Promise<DialResult>;
  readonly systemDnsServers?: () => readonly string[];
  readonly resolveServer?: (name: string) => string | undefined;
}

export interface DialResult {
  readonly connected: boolean;
  readonly response?: string;
}

export class SdwanHealthProbe {
  private readonly echoes: EchoProber;
  private readonly queries: DnsProber;

  constructor(private readonly deps: ProbeDeps) {
    this.echoes = new EchoProber((iface, packet, gateway) => { deps.send(iface, packet, gateway); });
    this.queries = new DnsProber((iface, packet, gateway) => { deps.send(iface, packet, gateway); });
  }

  async run(table: SdwanTable): Promise<readonly SdwanHealthTransition[]> {
    const changes: SdwanHealthTransition[] = [];
    for (const check of table.allHealthChecks()) {
      for (const sequence of check.members) {
        const member = table.member(sequence);
        if (!member) continue;
        const change = table.recordHealth(
          check.name, sequence, await this.measure(check, member));
        if (change) changes.push(change);
      }
    }
    return changes;
  }

  observeReply(packet: IPv4Packet): boolean { return this.echoes.observeReply(packet) || this.queries.observeReply(packet); }

  private async measure(
    check: SdwanHealthCheck, member: SdwanMember,
  ): Promise<{ alive: boolean; packetLossPercent: number; latencyMs: number; jitterMs: number }> {
    const source = this.deps.localIp(member.iface);
    if (source === undefined) {
      return { alive: false, packetLossPercent: DEAD_LOSS_PERCENT, latencyMs: 0, jitterMs: 0 };
    }

    let last = { alive: false, packetLossPercent: DEAD_LOSS_PERCENT, latencyMs: 0, jitterMs: 0 };
    for (const name of check.systemDns === true ? this.deps.systemDnsServers?.() ?? [] : check.servers) {
      const server = isValidIPv4(name) ? name : this.deps.resolveServer?.(name);
      if (server === undefined) continue;
      last = await this.probeServer(check, member, source, server);
      if (last.alive) return last;
    }
    return last;
  }

  private async probeServer(
    check: SdwanHealthCheck, member: SdwanMember, source: string, server: string,
  ): Promise<{ alive: boolean; packetLossPercent: number; latencyMs: number; jitterMs: number }> {
    const resolves = check.systemDns === true || check.protocol === 'dns';
    if (!resolves && check.protocol !== 'ping') {
      return this.probeOverTcp(check, member, server);
    }
    const target = { iface: member.iface, gateway: member.gateway, source, server };
    const burst = resolves
      ? this.queries.burst(target, check.dnsDomain ?? DEFAULT_REQUEST_DOMAIN, check.probeCount, check.probeTimeoutMs ?? Number.POSITIVE_INFINITY)
      : this.echoes.burst(target, check.probeCount, check.probeTimeoutMs);
    await this.deps.settle();
    burst.close();

    const summary = summarizeEchoes(burst.samples);
    return {
      alive: summary.answered > 0, packetLossPercent: summary.lossPercent,
      latencyMs: summary.latencyMs, jitterMs: summary.jitterMs,
    };
  }

  private async probeOverTcp(
    check: SdwanHealthCheck, member: SdwanMember, server: string,
  ): Promise<{ alive: boolean; packetLossPercent: number; latencyMs: number; jitterMs: number }> {
    const port = check.port > 0 ? check.port : check.protocol === 'https' ? HTTPS_DEFAULT_PORT : HTTP_DEFAULT_PORT;
    const request = check.protocol === 'http' || check.protocol === 'https'
      ? `GET ${check.httpGet ?? '/'} HTTP/1.1\r\nHost: ${server}\r\nConnection: close\r\n\r\n`
      : undefined;
    let answered = 0;
    for (let attempt = 0; attempt < check.probeCount; attempt++) {
      const result = this.deps.dial === undefined
        ? { connected: false } as DialResult
        : await this.deps.dial(member.iface, server, port, request, check.protocol === 'https');
      if (result.connected && (request === undefined || httpStatusAccepted(result.response))) answered++;
    }
    const loss = ((check.probeCount - answered) / check.probeCount) * 100;
    return { alive: answered > 0, packetLossPercent: loss, latencyMs: 0, jitterMs: 0 };
  }
}

const HTTP_DEFAULT_PORT = 80;
const HTTPS_DEFAULT_PORT = 443;
const DEFAULT_REQUEST_DOMAIN = 'www.example.com';

function httpStatusAccepted(response: string | undefined): boolean {
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(response ?? '')?.[1];
  return status !== undefined && Number(status) < 400;
}

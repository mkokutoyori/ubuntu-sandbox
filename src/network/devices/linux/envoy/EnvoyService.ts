import type { TcpStack } from '@/network/tcp/TcpStack';
import type { PortSpec } from '@/network/core/ports/PortNumber';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import { Http1ServerSession, type Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import { parseEnvoyConfig, type EnvoyConfig } from '@/network/envoy/EnvoyConfig';
import { envoyListenerHandler } from '@/network/envoy/EnvoyProxy';
import type { ServiceSocketServer } from '../ports/ServiceSocketServer';

export const ENVOY_CONFIG_PATH = '/etc/envoy/envoy.yaml';
export const ENVOY_DEFAULT_ADMIN_PORT = 15000;
const BACKLOG = 128;

export interface EnvoyServiceHost {
  tcpStack(): TcpStack;
  readFile(path: string): string | null;
  nowSeconds(): number;
  adminHandler(): Http1RequestHandler;
}

export class EnvoyService implements ServiceSocketServer {
  private readonly sessions = new Map<number, Http1ServerSession>();

  constructor(private readonly host: EnvoyServiceHost) {}

  loadConfig(): { config: EnvoyConfig | null; error: string | null } {
    const text = this.host.readFile(ENVOY_CONFIG_PATH);
    if (text === null) return { config: null, error: null };
    const parsed = parseEnvoyConfig(text, ENVOY_CONFIG_PATH);
    if (parsed.ok === false) return { config: null, error: parsed.error };
    return { config: parsed.config, error: null };
  }

  configuredPorts(): number[] {
    const { config } = this.loadConfig();
    const ports = new Set<number>([config !== null && config.adminPort > 0 ? config.adminPort : ENVOY_DEFAULT_ADMIN_PORT]);
    for (const listener of config?.listeners ?? []) ports.add(listener.port);
    return [...ports];
  }

  open(spec: PortSpec, identity?: ListenerIdentity): boolean {
    if (spec.protocol !== 'tcp') return false;
    if (this.sessions.has(spec.port)) return true;
    const { config } = this.loadConfig();
    const adminPort = config !== null && config.adminPort > 0 ? config.adminPort : ENVOY_DEFAULT_ADMIN_PORT;
    const listener = config?.listeners.find((candidate) => candidate.port === spec.port);
    let handler: Http1RequestHandler | null = null;
    if (spec.port === adminPort) handler = this.host.adminHandler();
    else if (listener !== undefined && config !== null) {
      handler = envoyListenerHandler(listener, config, { tcpStack: () => this.host.tcpStack(), nowSeconds: () => this.host.nowSeconds() });
    }
    if (handler === null) return false;
    const session = new Http1ServerSession(this.host.tcpStack(), spec.port, handler);
    try { session.start(identity, BACKLOG); } catch { return false; }
    this.sessions.set(spec.port, session);
    return true;
  }

  close(spec: PortSpec): void {
    this.sessions.get(spec.port)?.stop();
    this.sessions.delete(spec.port);
  }
}

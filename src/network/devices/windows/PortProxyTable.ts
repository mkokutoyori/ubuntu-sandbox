import type { IEventBus } from '@/events/EventBus';
import type { PSRegistryProvider, RegistryAddress } from './PSRegistryProvider';
import { PORT_PROXY_FAMILIES, PortProxyRule, type PortProxyFamily } from './PortProxyRule';

const PORT_PROXY_KEY = ['SYSTEM', 'CurrentControlSet', 'Services', 'PortProxy'] as const;

function familyKey(family: PortProxyFamily): RegistryAddress {
  return { root: 'HKLM', segments: [...PORT_PROXY_KEY, family, 'tcp'], machine: null };
}

function familyPath(family: PortProxyFamily): string {
  return `HKLM:\\${familyKey(family).segments.join('\\')}`;
}

function parseEndpoint(text: string): { address: string; port: number } | null {
  const match = /^([^/]+)\/(\d+)$/.exec(text);
  const port = match === null ? 0 : Number(match[2]);
  return match === null || port < 1 || port > 65535 ? null : { address: match[1], port };
}

export class PortProxyTable {
  private bus: IEventBus | null = null;
  private deviceId = '';

  constructor(private readonly registry: () => PSRegistryProvider) {}

  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
    for (const rule of this.list()) this.publish('added', rule);
  }

  add(rule: PortProxyRule): PortProxyRule | null {
    const previous = this.find(rule.key);
    if (previous) this.publish('removed', previous);
    this.registry().createKey(familyKey(rule.family));
    this.registry().setValue(familyKey(rule.family), `${rule.listenAddress}/${rule.listenPort}`, 'String', `${rule.connectAddress}/${rule.connectPort}`);
    this.publish('added', rule);
    return previous;
  }

  remove(family: PortProxyFamily, listenAddress: string, listenPort: number): boolean {
    const rule = this.find(`${family}|${listenAddress}|${listenPort}`);
    if (!rule) return false;
    this.registry().deleteValue(familyKey(family), `${listenAddress}/${listenPort}`);
    this.publish('removed', rule);
    return true;
  }

  reset(): void {
    for (const rule of this.list()) this.remove(rule.family, rule.listenAddress, rule.listenPort);
  }

  list(): PortProxyRule[] {
    return PORT_PROXY_FAMILIES.flatMap((family) => this.byFamily(family));
  }

  byFamily(family: PortProxyFamily): PortProxyRule[] {
    return Object.entries(this.registry().getItemPropertyValues(familyPath(family)) ?? {}).flatMap(([name, data]) => {
      const listen = parseEndpoint(name);
      const connect = parseEndpoint(String(data));
      return listen === null || connect === null ? [] : [new PortProxyRule(family, listen.address, listen.port, connect.address, connect.port)];
    });
  }

  get size(): number {
    return this.list().length;
  }

  private find(key: string): PortProxyRule | null {
    return this.list().find((rule) => rule.key === key) ?? null;
  }

  private publish(kind: 'added' | 'removed', rule: PortProxyRule): void {
    this.bus?.publish({
      topic: kind === 'added' ? 'windows.portproxy.added' : 'windows.portproxy.removed',
      payload: {
        deviceId: this.deviceId,
        protocol: rule.family,
        listenAddress: rule.listenAddress,
        listenPort: rule.listenPort,
        connectAddress: rule.connectAddress,
        connectPort: rule.connectPort,
      },
    });
  }
}

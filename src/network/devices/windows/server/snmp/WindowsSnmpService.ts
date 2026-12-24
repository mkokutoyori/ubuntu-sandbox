import { IPAddress } from '@/network/core/types';
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import { SnmpAgent, type SnmpHost } from '@/network/snmp/SnmpAgent';
import { UDP_PORT_SNMP, type SnmpCommunityAcl } from '@/network/snmp/types';
import type { UdpListener } from '@/network/devices/EndHost';

export const SNMP_PARAMETERS_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\SNMP\\Parameters';
export const SNMP_VALID_COMMUNITIES_KEY = `${SNMP_PARAMETERS_KEY}\\ValidCommunities`;
export const SNMP_PERMITTED_MANAGERS_KEY = `${SNMP_PARAMETERS_KEY}\\PermittedManagers`;
export const SNMP_AGENT_KEY = `${SNMP_PARAMETERS_KEY}\\RFC1156Agent`;

export const SNMP_RIGHTS = { none: 1, notify: 2, readOnly: 4, readWrite: 8, readCreate: 16 } as const;

const WINDOWS_SYS_OBJECT_ID = '1.3.6.1.4.1.311.1.1.3.1.3';
const DEFAULT_SYS_SERVICES = 76;

export interface WindowsSnmpRegistry {
  getItemPropertyValues(path: string): Record<string, unknown> | null | undefined;
}

export interface WindowsSnmpPlatform {
  registry(): WindowsSnmpRegistry;
  host(): SnmpHost;
  bus(): IEventBus;
  scheduler(): IScheduler;
  resolveHost(name: string): IPAddress | null;
  udpBind(port: number, listener: UdpListener, processName: string, owner: { pid?: number; service?: string }): number | false;
  udpClose(port: number): void;
}

export interface WindowsSnmpIdentity {
  readonly pid?: number;
  readonly processName?: string;
  readonly service?: string;
}

function numeric(value: unknown): number {
  return Number(value);
}

export function communitiesFromRegistry(registry: WindowsSnmpRegistry): SnmpCommunityAcl[] {
  const values = registry.getItemPropertyValues(SNMP_VALID_COMMUNITIES_KEY) ?? {};
  const entries: SnmpCommunityAcl[] = [];
  for (const [name, raw] of Object.entries(values)) {
    const rights = numeric(raw);
    if (rights === SNMP_RIGHTS.readOnly) entries.push({ community: name, access: 'ro' });
    else if (rights === SNMP_RIGHTS.readWrite || rights === SNMP_RIGHTS.readCreate) entries.push({ community: name, access: 'rw' });
  }
  return entries;
}

export class WindowsSnmpService {
  private agent: SnmpAgent | null = null;
  private port: number | null = null;

  constructor(private readonly platform: WindowsSnmpPlatform) {}

  isRunning(): boolean {
    return this.agent !== null;
  }

  start(identity: WindowsSnmpIdentity = {}): void {
    if (this.agent !== null) return;
    const agent = new SnmpAgent(this.platform.host(), () => this.platform.bus(), () => this.platform.scheduler());
    agent.start();
    const bound = this.platform.udpBind(UDP_PORT_SNMP, (delivery) => {
      if (this.agent !== agent || !(delivery.sourceIP instanceof IPAddress) || !(delivery.destinationIP instanceof IPAddress)) return;
      this.refresh(agent, delivery.sourceIP);
      agent.handleUdp(delivery.inPort, delivery.sourceIP, delivery.udp, delivery.destinationIP);
    }, identity.processName ?? 'snmp', { pid: identity.pid, service: identity.service ?? 'SNMP' });
    if (bound === false) {
      agent.stop();
      return;
    }
    this.agent = agent;
    this.port = bound;
  }

  stop(): void {
    if (this.agent === null) return;
    this.agent.stop();
    if (this.port !== null) this.platform.udpClose(this.port);
    this.agent = null;
    this.port = null;
  }

  private refresh(agent: SnmpAgent, source: IPAddress): void {
    const registry = this.platform.registry();
    const managerValues = registry.getItemPropertyValues(SNMP_PERMITTED_MANAGERS_KEY) ?? {};
    const managers = Object.values(managerValues).flatMap((value) => {
      const text = String(value);
      const parsed = IPAddress.tryParse(text) ?? this.platform.resolveHost(text);
      return parsed === null ? [] : [parsed];
    });
    const permitted = managers.length === 0 || managers.some((manager) => manager.toString() === source.toString());
    agent.replaceCommunities(permitted ? communitiesFromRegistry(registry) : []);
    const identification = registry.getItemPropertyValues(SNMP_AGENT_KEY) ?? {};
    agent.setContact(String(identification.sysContact ?? ''));
    agent.setLocation(String(identification.sysLocation ?? ''));
    const services = identification.sysServices;
    agent.setServices(services === undefined ? DEFAULT_SYS_SERVICES : numeric(services));
  }
}

export function windowsSnmpHost(
  base: Omit<SnmpHost, 'getSysDescr' | 'getSysObjectId'>, buildNumber: () => number,
): SnmpHost {
  return {
    ...base,
    getSysDescr: () => `Hardware: Intel64 Family 6 Model 85 Stepping 7 AT/AT COMPATIBLE - Software: Windows Version 6.3 (Build ${buildNumber()} Multiprocessor Free)`,
    getSysObjectId: () => WINDOWS_SYS_OBJECT_ID,
  };
}

export const RSS_PROFILES = ['Closest', 'ClosestStatic', 'NUMA', 'NUMAStatic', 'Conservative'] as const;
export type RssProfile = typeof RSS_PROFILES[number];

export interface NetAdapterRssSettings {
  enabled: boolean;
  numberOfReceiveQueues: number;
  profile: RssProfile;
  baseProcessorGroup: number;
  baseProcessorNumber: number;
  maxProcessorGroup: number;
  maxProcessorNumber: number;
  maxProcessors: number;
  numaNode: number;
}

export type NetAdapterRssPatch = Partial<NetAdapterRssSettings>;

export class NetAdapterRssStore {
  private readonly byPort = new Map<string, NetAdapterRssSettings>();

  constructor(private readonly logicalProcessors: () => number) {}

  get(portName: string): NetAdapterRssSettings {
    let settings = this.byPort.get(portName);
    if (settings === undefined) {
      const processors = Math.max(1, this.logicalProcessors());
      settings = {
        enabled: true,
        numberOfReceiveQueues: Math.min(processors, 4),
        profile: 'NUMAStatic',
        baseProcessorGroup: 0,
        baseProcessorNumber: 0,
        maxProcessorGroup: 0,
        maxProcessorNumber: processors - 1,
        maxProcessors: processors,
        numaNode: 0,
      };
      this.byPort.set(portName, settings);
    }
    return { ...settings };
  }

  set(portName: string, patch: NetAdapterRssPatch): NetAdapterRssSettings {
    const next = { ...this.get(portName), ...patch };
    this.byPort.set(portName, next);
    return { ...next };
  }
}

export function parseRssProfile(text: string): RssProfile | null {
  return RSS_PROFILES.find((profile) => profile.toLowerCase() === text.toLowerCase()) ?? null;
}

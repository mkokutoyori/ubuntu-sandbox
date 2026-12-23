import type { FirewallLogRecord } from '../logging/FirewallLogStore';

export type TriggerFrequency = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'once';

export interface TriggerSchedule {
  readonly frequency: TriggerFrequency;
  readonly hour: number;
  readonly minute: number;
  readonly weekday: string;
  readonly day: number;
  readonly dateTime: string;
}

export interface AutomationTrigger {
  readonly name: string;
  readonly eventType: string;
  readonly logIds: readonly number[];
  readonly fields: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  readonly vdoms: readonly string[];
  readonly stitchName?: string;
  readonly schedule?: TriggerSchedule;
}

export interface AutomationAction {
  readonly name: string;
  readonly type: string;
  readonly minimumIntervalSec: number;
  readonly email?: {
    readonly to: readonly string[];
    readonly from: string;
    readonly subject: string;
    readonly message: string;
  };
  readonly script?: { readonly text: string; readonly accessProfile: string; readonly outputLimitBytes: number };
  readonly webhook?: {
    readonly protocol: 'http' | 'https';
    readonly method: string;
    readonly uri: string;
    readonly port: number;
    readonly body: string;
    readonly headers: ReadonlyArray<{ readonly key: string; readonly value: string }>;
    readonly verifyHost: boolean;
  };
  readonly systemAction?: string;
}

export interface StitchStep {
  readonly action: string;
  readonly delaySec: number;
  readonly required: boolean;
}

export interface AutomationStitch {
  readonly name: string;
  readonly trigger: string;
  readonly enabled: boolean;
  readonly steps: readonly StitchStep[];
}

export interface ActionInput {
  readonly stitch: string;
  readonly record?: FirewallLogRecord;
  readonly results: string;
}

export interface ActionOutcome {
  readonly ok: boolean;
  readonly results?: string;
}

export interface RunCounters {
  hits: number;
  lastAt: number | null;
}

export interface DeliveryCounters {
  total: number;
  running: number;
  done: number;
  dropped: number;
}

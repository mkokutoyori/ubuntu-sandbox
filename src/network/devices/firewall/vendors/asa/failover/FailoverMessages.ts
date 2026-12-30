import { sha256Hex } from '@/crypto/hash';
import type { HaSyncedRoutes, HaSyncedSession } from '../../../ha/HaTypes';
import type { TranslationSlot } from '../../../nat/TranslationSlots';
import type { FailoverUnit } from './AsaFailoverSettings';

export const IP_PROTO_SCPS = 105;

export type FailoverState =
  | 'Disabled' | 'Not Detected' | 'Negotiation' | 'Cold Standby' | 'Sync Config' | 'Sync File System' | 'Bulk Sync' | 'Standby Ready' | 'Failed'
  | 'Just Active' | 'Active Drain' | 'Active Applying Config' | 'Active Config Applied' | 'Active';

export type LinkCondition = 'Normal' | 'No Link' | 'Link Down' | 'Testing' | 'Failed' | 'Unknown';

export interface UnitInterface {
  readonly nameif: string;
  readonly address: string;
  readonly condition: LinkCondition;
  readonly monitored: boolean;
  readonly waiting: boolean;
  readonly receives: boolean;
}

export type FailureCause = 'None' | 'Interface Failure' | 'Comm Failure';

export interface UnitReport {
  readonly unit: FailoverUnit;
  readonly state: FailoverState;
  readonly active: boolean;
  readonly activeSeconds: number;
  readonly serial: string;
  readonly version: string;
  readonly macs: readonly (readonly [string, string])[];
  readonly interfaces: readonly UnitInterface[];
  readonly failures: number;
}

export type FailoverBody =
  | { readonly kind: 'hello'; readonly report: UnitReport }
  | { readonly kind: 'interface-hello' }
  | { readonly kind: 'switch'; readonly want: 'active' | 'standby' }
  | { readonly kind: 'reset' | 'reload' | 'configuration-request' | 'bulk-request' }
  | { readonly kind: 'configuration'; readonly lines: readonly string[] }
  | { readonly kind: 'command'; readonly context: readonly string[]; readonly line: string }
  | { readonly kind: 'execute'; readonly exchange: number; readonly line: string }
  | { readonly kind: 'executed'; readonly exchange: number; readonly output: string; readonly mode: string }
  | { readonly kind: 'connections'; readonly opened: readonly HaSyncedSession[]; readonly closed: readonly string[] }
  | { readonly kind: 'translations'; readonly slots: readonly TranslationSlot[] }
  | { readonly kind: 'routes'; readonly routes: HaSyncedRoutes };

export interface FailoverMessage {
  readonly type: 'asa-failover';
  readonly unit: FailoverUnit;
  readonly proof: string;
  readonly body: FailoverBody;
}

export const proofOf = (secret: string): string => (secret === '' ? '' : sha256Hex(`failover:${secret}`));

export function failoverMessageIn(payload: unknown): FailoverMessage | undefined {
  const candidate = payload as Partial<FailoverMessage> | undefined;
  return candidate?.type === 'asa-failover' ? candidate as FailoverMessage : undefined;
}

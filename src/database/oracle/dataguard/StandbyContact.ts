export interface StandbyContact {
  readonly dbid: number;
  readonly openMode: 'MOUNTED-STANDBY' | 'OPEN_READ-ONLY';
  readonly recovering: boolean;
  readonly appliedSequence: number;
  readonly receivedThroughScn: number | null;
  readonly recoveredThroughScn: number | null;
  readonly standbyLogs: number;
}

export interface StandbyStatusRequest {
  readonly fromDbUniqueName: string;
  readonly configuration: readonly string[] | null;
}

export interface ShippedLogBranch {
  readonly dbid: number;
  readonly resetScn: number;
  readonly resetTimeMs: number;
}

export function dataGuardMembers(logArchiveConfig: string | undefined): readonly string[] | null {
  const declared = /DG_CONFIG\s*=\s*\(([^)]*)\)/i.exec(logArchiveConfig ?? '')?.[1];
  if (declared === undefined) return null;
  return declared.split(',').map((name) => name.trim().replace(/^["']|["']$/g, '').toUpperCase()).filter((name) => name !== '');
}

export function configurationsDisagree(sender: StandbyStatusRequest, receiver: readonly string[] | null): boolean {
  if (sender.configuration === null && receiver === null) return false;
  return !(receiver ?? []).includes(sender.fromDbUniqueName.toUpperCase());
}

export function contactApplied(contact: StandbyContact | null, log: { readonly sequence: number; readonly nextScn: number }): boolean {
  if (contact === null) return false;
  return contact.recoveredThroughScn === null ? log.sequence <= contact.appliedSequence : log.nextScn <= contact.recoveredThroughScn;
}

export interface TransportState {
  readonly status: 'VALID' | 'ERROR';
  readonly error: string | null;
  readonly sequence: number;
  readonly contact: StandbyContact | null;
  readonly failedAtMs?: number;
}

export interface ReceivedRedo {
  readonly name: string;
  readonly thread: number;
  readonly sequence: number;
  readonly scn: number;
  readonly body: string;
  readonly creator?: string;
  readonly firstScn?: number;
  readonly firstTime?: number;
  readonly nextTime?: number;
  readonly branch?: ShippedLogBranch;
}

export const STANDBY_CRITERIA = ['APPLIED ON ALL STANDBY', 'APPLIED ON STANDBY', 'SHIPPED TO ALL STANDBY', 'SHIPPED TO STANDBY'] as const;
export type StandbyCriterion = typeof STANDBY_CRITERIA[number];

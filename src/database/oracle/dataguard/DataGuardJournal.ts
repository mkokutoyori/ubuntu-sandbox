export type DataGuardFacility = 'Log Transport Services' | 'Log Apply Services' | 'Fetch Archive Log' | 'Remote File Server';

export interface DataGuardMessage {
  readonly facility: DataGuardFacility;
  readonly severity: 'Informational' | 'Warning' | 'Error' | 'Control';
  readonly destId: number;
  readonly errorCode: number;
  readonly atMs: number;
  readonly text: string;
}

const KEPT_MESSAGES = 256;

const hexScn = (scn: number): string => `0x${scn.toString(16).padStart(16, '0')}`;

export function archivingSpan(log: { readonly sequence: number; readonly firstScn: number; readonly nextScn: number }): string {
  return `T-1.S-${log.sequence} (SCN:${hexScn(log.firstScn)}-SCN:${hexScn(log.nextScn)})`;
}

export class DataGuardJournal {
  private entries: DataGuardMessage[] = [];

  restart(atMs: number, archiving: boolean): void {
    this.entries = [];
    const transport = (text: string): void => this.note({ facility: 'Log Transport Services', atMs, text });
    transport('Redo network throttle feature is disabled at mount time');
    if (archiving) ['STARTING ARCH PROCESSES', 'ARC0: Archival started', 'STARTING ARCH PROCESSES COMPLETE'].forEach(transport);
  }

  note(message: Pick<DataGuardMessage, 'facility' | 'atMs' | 'text'> & Partial<DataGuardMessage>): void {
    this.entries.push({ severity: 'Informational', destId: 0, errorCode: 0, ...message });
    if (this.entries.length > KEPT_MESSAGES) this.entries.shift();
  }

  all(): readonly DataGuardMessage[] { return this.entries; }
}

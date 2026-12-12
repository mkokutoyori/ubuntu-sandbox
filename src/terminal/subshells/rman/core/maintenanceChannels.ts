import { RMAN_ERRORS, rmanMessage } from './RmanMessages';

const ALLOCATION = /^ALLOCATE\s+CHANNEL\s+FOR\s+MAINTENANCE\s+DEVICE\s+TYPE\s+DISK((?:\s+(?:MAXPIECESIZE\s+\d+\s*[KMG]?|FORMAT\s+'[^']*'|RATE\s+\d+\s*[KMG]?))*)$/i;

export const MAINTENANCE_ALLOCATION_COMMAND = /^ALLOCATE\s+CHANNEL\s+FOR\s+MAINTENANCE\b/i;

export const MAINTENANCE_CHANNEL_COMMANDS = /^(?:CROSSCHECK|DELETE|CHANGE)\b/i;

export function isMaintenanceAllocation(statement: string): boolean {
  return ALLOCATION.test(statement.trim());
}

export class MaintenanceChannels {
  private readonly open: string[] = [];
  private warned = false;
  private nextSid = 101;

  get allocated(): boolean {
    return this.open.length > 0;
  }

  allocate(): string[] {
    const name = `ORA_MAINT_DISK_${this.open.length + 1}`;
    const warning = this.open.length === 1 && !this.warned
      ? [rmanMessage(RMAN_ERRORS.RMAN_06908), rmanMessage(RMAN_ERRORS.RMAN_06909)]
      : [];
    if (warning.length > 0) this.warned = true;
    this.open.push(name);
    return [...warning, `allocated channel: ${name}`, `channel ${name}: SID=${this.nextSid++} device type=DISK`];
  }

  release(): string[] {
    const lines = this.open.map(name => `released channel: ${name}`);
    this.open.length = 0;
    return lines;
  }
}

import { RMAN_ERRORS, rmanMessage } from './RmanMessages';
import { MAINTENANCE_ALLOCATION_COMMAND, MAINTENANCE_CHANNEL_COMMANDS } from './maintenanceChannels';

const FRESH_CHANNEL_COMMAND = /^(?:CROSSCHECK\s+(?:ARCHIVELOG|COPY|CONTROLFILECOPY|DATAFILECOPY)\b|CHANGE\s+ARCHIVELOG\b.*\bCROSSCHECK\b|CHANGE\s+(?:ARCHIVELOG|COPY|DATAFILECOPY)\b.*(?<!UN)AVAILABLE\b|DELETE\s+(?:NOPROMPT\s+)?(?:EXPIRED\s+)?(?:ARCHIVELOG|COPY)\b)/;
const REUSED_CHANNEL_COMMAND = /^(?:CROSSCHECK|DELETE|CHANGE|RESTORE\s+(?:CONTROLFILE|SPFILE))\b/;
const MOUNT_COMMAND = /^ALTER\s+DATABASE\s+MOUNT\b/;
const PARALLEL_WARNING = rmanMessage(RMAN_ERRORS.RMAN_06908);
const ALLOCATED = 'allocated channel: ORA_DISK_1';
const REUSED = 'using channel ORA_DISK_1';
const RELEASED = 'released channel: ORA_DISK_1';
const CHANNEL_DETAIL = /^channel ORA_DISK_1: SID=\d+ device type=DISK$/;
export const USER_CHANNEL_ALLOCATED = /^allocated channel: (?!ORA_)/;

export class AutomaticChannelSession {
  private open = false;
  private maintenance = false;
  private detail = 'channel ORA_DISK_1: SID=100 device type=DISK';

  get isOpen(): boolean { return this.open; }

  usesMaintenanceChannel(command: string): boolean { return this.maintenance && MAINTENANCE_CHANNEL_COMMANDS.test(command); }

  reset(): void { this.open = false; this.maintenance = false; }

  apply(command: string, lines: readonly string[]): string[] {
    if (MOUNT_COMMAND.test(command)) {
      const released = this.open;
      this.open = false;
      return [...(released ? [RELEASED] : []), ...lines];
    }
    if (MAINTENANCE_ALLOCATION_COMMAND.test(command)) {
      const released = this.open;
      this.open = false;
      this.maintenance = true;
      const at = lines.findIndex(line => line === PARALLEL_WARNING || line.startsWith('allocated channel: '));
      return released && at >= 0 ? [...lines.slice(0, at), RELEASED, ...lines.slice(at)] : [...lines];
    }
    if (/^RELEASE\s+CHANNEL;?$/.test(command) && lines.some(line => line.startsWith('released channel: ORA_MAINT_'))) {
      this.maintenance = false;
      return [...lines];
    }
    if (this.usesMaintenanceChannel(command)) {
      const marker = lines.findIndex(line => line === ALLOCATED || line === REUSED);
      if (marker < 0) return [...lines];
      const width = lines[marker] === ALLOCATED && CHANNEL_DETAIL.test(lines[marker + 1] ?? '') ? 2 : 1;
      return [...lines.slice(0, marker), ...lines.slice(marker + width)];
    }
    const userAllocation = lines.findIndex(line => USER_CHANNEL_ALLOCATED.test(line));
    if (userAllocation >= 0) {
      const released = this.open;
      this.open = false;
      return released ? [...lines.slice(0, userAllocation), RELEASED, ...lines.slice(userAllocation)] : [...lines];
    }
    const fresh = FRESH_CHANNEL_COMMAND.test(command);
    const reused = !fresh && REUSED_CHANNEL_COMMAND.test(command);
    if (!fresh && !reused) {
      if (lines.some(line => line === ALLOCATED || line === REUSED)) this.open = true;
      return [...lines];
    }
    const marker = lines.findIndex(line => line === ALLOCATED || line === REUSED);
    if (marker < 0) return [...lines];

    const hasDetail = lines[marker] === ALLOCATED && CHANNEL_DETAIL.test(lines[marker + 1] ?? '');
    if (hasDetail) this.detail = lines[marker + 1];
    const width = hasDetail ? 2 : 1;
    const before = lines.slice(0, marker);
    const after = lines.slice(marker + width);
    if (reused && this.open) return [...before, REUSED, ...after];
    const announced = [...(fresh && this.open ? [RELEASED] : []), ALLOCATED, this.detail];
    this.open = true;
    return [...before, ...announced, ...after];
  }
}

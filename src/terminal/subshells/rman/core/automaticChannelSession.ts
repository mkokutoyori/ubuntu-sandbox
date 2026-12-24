import type { ChannelSessions } from './channelSessions';
import { MAINTENANCE_ALLOCATION_COMMAND, MAINTENANCE_CHANNEL_COMMANDS } from './maintenanceChannels';

const FRESH_CHANNEL_COMMAND = /^(?:CROSSCHECK\s+(?:ARCHIVELOG|COPY|CONTROLFILECOPY|DATAFILECOPY)\b|CHANGE\s+(?:ARCHIVELOG|COPY|DATAFILECOPY|CONTROLFILECOPY)\b.*\b(?:CROSSCHECK|VALIDATE)\b|CHANGE\s+(?:COPY|DATAFILECOPY|CONTROLFILECOPY)\b.*\bDELETE\b|CHANGE\s+(?:ARCHIVELOG|COPY|DATAFILECOPY|CONTROLFILECOPY)\b.*(?<!UN)AVAILABLE\b|DELETE\s+(?:NOPROMPT\s+)?(?:EXPIRED\s+(?:NOPROMPT\s+)?)?(?:ARCHIVELOG|COPY|DATAFILECOPY|CONTROLFILECOPY)\b)/;
const DEVICE_COMMAND = /^(?:CROSSCHECK|DELETE|CHANGE)\b[^'"]*(?:(?:'[^']*'|"[^"]*")[^'"]*)*(?<!\bTO)\sDEVICE\s+TYPE\b/;
const CHANNELLESS_COMMAND = /^CHANGE\b.*\sUNCATALOG(?:\s+NOPROMPT)?\s*;?$/;
const REUSED_CHANNEL_COMMAND = /^(?:CROSSCHECK|DELETE|CHANGE|REPAIR|RESTORE\s+(?:CONTROLFILE|SPFILE))\b/;
export const IMPLICIT_CROSSCHECK_STEP = 'implicit_crosscheck';
const DATABASE_MOUNTED = 'database mounted';
const DUPLICATE_COMMAND = /^DUPLICATE\b/i;
const INSTANCE_COMMAND = /^(?:STARTUP|SHUTDOWN)\b/;
export const MOUNT_COMMAND = /^ALTER\s+DATABASE\s+MOUNT\b/;
const ALLOCATED = 'allocated channel: ORA_DISK_1';
const REUSED = 'using channel ORA_DISK_1';
const RELEASED = 'released channel: ORA_DISK_1';
const CHANNEL_DETAIL = /^channel ORA_DISK_1: SID=\d+ device type=DISK$/;
export const CHANNEL_CONFIGURATION_COMMAND = /^CONFIGURE\s+(?:DEVICE\s+TYPE|CHANNEL)\b/i;
export const USER_CHANNEL_ALLOCATED = /^allocated channel: (?!ORA_)/;

function withoutChannelLines(lines: readonly string[]): string[] {
  return lines.filter(line => line !== ALLOCATED && line !== REUSED && !CHANNEL_DETAIL.test(line));
}

export class AutomaticChannelSession {
  private isAllocated = false;
  private width = 1;
  private maintenance = false;

  constructor(private readonly sessions: ChannelSessions) {}

  private get open(): boolean { return this.isAllocated; }

  private set open(allocated: boolean) {
    if (this.isAllocated && !allocated) this.sessions.releaseAutomatic();
    this.isAllocated = allocated;
  }

  get isOpen(): boolean { return this.open; }

  usesMaintenanceChannel(command: string): boolean { return this.maintenance && MAINTENANCE_CHANNEL_COMMANDS.test(command); }

  reset(): void { this.open = false; this.maintenance = false; }

  apply(command: string, channels: number, lines: readonly string[]): string[] {
    return DUPLICATE_COMMAND.test(command) ? [...lines] : this.widened(this.sequenced(command, lines), channels);
  }

  abandoned(): string[] {
    if (!this.open) return [];
    this.open = false;
    return this.widened([RELEASED], this.width);
  }

  private widened(lines: readonly string[], channels: number): string[] {
    const shown: string[] = [];
    for (let at = 0; at < lines.length; at++) {
      const line = lines[at];
      if (line === ALLOCATED) this.width = channels;
      const names = Array.from({ length: this.width }, (_, index) => `ORA_DISK_${index + 1}`);
      if (line === ALLOCATED && CHANNEL_DETAIL.test(lines[at + 1] ?? '')) {
        at++;
        shown.push(...names.flatMap((name, index) => [`allocated channel: ${name}`, `channel ${name}: SID=${this.sessions.sidOf(name)} device type=DISK`]));
      } else if (line === ALLOCATED || line === REUSED || line === RELEASED) {
        shown.push(...names.map(name => line.replace('ORA_DISK_1', name)));
      } else {
        shown.push(line);
      }
    }
    return shown;
  }

  private sequenced(command: string, lines: readonly string[]): string[] {
    if (CHANNEL_CONFIGURATION_COMMAND.test(command)) {
      const released = this.open && lines.some(line => /successfully (?:stored|deleted|reset)/.test(line));
      if (released) this.open = false;
      const end = lines.at(-1) === '' ? lines.length - 1 : lines.length;
      return released ? [...lines.slice(0, end), RELEASED, ...lines.slice(end)] : [...lines];
    }
    if (INSTANCE_COMMAND.test(command)) {
      const mounted = this.open && !command.startsWith('SHUTDOWN') && lines[0] === 'database is already started' ? lines.indexOf(DATABASE_MOUNTED) + 1 : 0;
      this.reset();
      return mounted > 0 ? [...lines.slice(0, mounted), RELEASED, ...lines.slice(mounted)] : [...lines];
    }
    if (MOUNT_COMMAND.test(command)) {
      const released = this.open;
      this.open = false;
      return [...(released ? [RELEASED] : []), ...lines];
    }
    if (MAINTENANCE_ALLOCATION_COMMAND.test(command)) {
      const released = this.open;
      this.open = false;
      this.maintenance = true;
      const at = lines.findIndex(line => line.startsWith('allocated channel: '));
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
    if (CHANNELLESS_COMMAND.test(command)) return withoutChannelLines(lines);
    const fresh = FRESH_CHANNEL_COMMAND.test(command) || DEVICE_COMMAND.test(command);
    const reused = !fresh && REUSED_CHANNEL_COMMAND.test(command);
    if (!fresh && !reused) {
      if (lines.some(line => line === ALLOCATED || line === REUSED)) this.open = true;
      return [...lines];
    }
    const marker = lines.findIndex(line => line === ALLOCATED || line === REUSED);
    if (marker < 0) return [...lines];

    const hasDetail = lines[marker] === ALLOCATED && CHANNEL_DETAIL.test(lines[marker + 1] ?? '');
    const width = hasDetail ? 2 : 1;
    const before = lines.slice(0, marker);
    const after = lines.slice(marker + width);
    if (reused && this.open) return [...before, REUSED, ...after];
    const announced = [...(fresh && this.open ? [RELEASED] : []), ALLOCATED, hasDetail ? lines[marker + 1] : `channel ORA_DISK_1: SID=${this.sessions.sidOf('ORA_DISK_1')} device type=DISK`];
    this.open = true;
    return [...before, ...announced, ...after];
  }
}

const FRESH_CHANNEL_COMMAND = /^(?:CROSSCHECK\s+(?:ARCHIVELOG|COPY)\b|CHANGE\s+ARCHIVELOG\b.*\bCROSSCHECK\b|CHANGE\s+(?:ARCHIVELOG|COPY|DATAFILECOPY)\b.*(?<!UN)AVAILABLE\b|DELETE\s+(?:NOPROMPT\s+)?(?:EXPIRED\s+)?(?:ARCHIVELOG|COPY)\b)/;
const REUSED_CHANNEL_COMMAND = /^(?:CROSSCHECK|DELETE|CHANGE|RESTORE\s+(?:CONTROLFILE|SPFILE))\b/;
const MOUNT_COMMAND = /^ALTER\s+DATABASE\s+MOUNT\b/;
const ALLOCATED = 'allocated channel: ORA_DISK_1';
const REUSED = 'using channel ORA_DISK_1';
const RELEASED = 'released channel: ORA_DISK_1';
const CHANNEL_DETAIL = /^channel ORA_DISK_1: SID=\d+ device type=DISK$/;

export class AutomaticChannelSession {
  private open = false;
  private detail = 'channel ORA_DISK_1: SID=100 device type=DISK';

  reset(): void { this.open = false; }

  apply(command: string, lines: readonly string[]): string[] {
    if (MOUNT_COMMAND.test(command)) {
      const released = this.open;
      this.open = false;
      return [...(released ? [RELEASED] : []), ...lines];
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

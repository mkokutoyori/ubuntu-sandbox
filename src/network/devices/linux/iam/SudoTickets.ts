const MS_PER_MINUTE = 60_000;
export const DEFAULT_TIMESTAMP_TIMEOUT_MINUTES = 15;

export class SudoTickets {
  private readonly granted = new Map<string, number>();

  grant(user: string, terminal: string, nowMs: number): void {
    this.granted.set(SudoTickets.key(user, terminal), nowMs);
  }

  remembers(user: string, terminal: string, nowMs: number, timeoutMinutes: number): boolean {
    const since = this.granted.get(SudoTickets.key(user, terminal));
    if (since === undefined || timeoutMinutes === 0) return false;
    return timeoutMinutes < 0 || (nowMs >= since && nowMs - since < timeoutMinutes * MS_PER_MINUTE);
  }

  forget(user: string, terminal: string): void {
    this.granted.delete(SudoTickets.key(user, terminal));
  }

  forgetUser(user: string): void {
    for (const key of [...this.granted.keys()]) if (key.startsWith(`${user}\n`)) this.granted.delete(key);
  }

  clear(): void {
    this.granted.clear();
  }

  private static key(user: string, terminal: string): string {
    return `${user}\n${terminal}`;
  }
}

const DAY_MS = 86_400_000;
export const DEFAULT_HISTORY_DAYS = 90;

export interface LoginAttempt { readonly atMs: number; readonly from: string; readonly accepted: boolean }

export interface LoginSummary {
  readonly user: string;
  readonly logins: number;
  readonly lastSuccess?: LoginAttempt;
  readonly failuresSince: number;
  readonly lastFailure?: LoginAttempt;
  readonly privilege?: number;
  readonly changed?: { readonly from: number; readonly to: number; readonly atMs: number };
}

export class AsaLoginHistory {
  private readonly attempts = new Map<string, LoginAttempt[]>();
  private readonly privileges = new Map<string, { level: number; changed?: LoginSummary['changed'] }>();

  constructor(private readonly now: () => number, private readonly days: () => number | null) {}

  record(user: string, from: string, accepted: boolean, privilege?: number): void {
    if (this.days() === null) return;
    this.attempts.set(user, [...this.recent(user), { atMs: this.now(), from, accepted }]);
    if (!accepted || privilege === undefined) return;
    const held = this.privileges.get(user);
    this.privileges.set(user, held === undefined || held.level === privilege ? { ...held, level: privilege } : { level: privilege, changed: { from: held.level, to: privilege, atMs: this.now() } });
  }

  private recent(user: string): readonly LoginAttempt[] {
    const oldest = this.now() - (this.days() ?? 0) * DAY_MS;
    return (this.attempts.get(user) ?? []).filter(({ atMs }) => atMs >= oldest);
  }

  users(): readonly string[] { return [...this.attempts.keys()].filter((user) => this.recent(user).length > 0); }

  summary(user: string): LoginSummary {
    const recent = this.recent(user);
    const successes = recent.filter(({ accepted }) => accepted);
    const lastSuccess = successes.at(-1);
    const failures = recent.filter(({ accepted }) => !accepted);
    const { level, changed } = this.privileges.get(user) ?? {};
    return { user, logins: successes.length, lastSuccess, lastFailure: failures.at(-1), failuresSince: failures.filter(({ atMs }) => lastSuccess === undefined || atMs >= lastSuccess.atMs).length, privilege: level, changed };
  }

  failuresBefore(user: string): number {
    const recent = this.recent(user);
    const last = recent.map(({ accepted }) => accepted).lastIndexOf(true);
    const previous = recent.slice(0, Math.max(last, 0)).map(({ accepted }) => accepted).lastIndexOf(true);
    return recent.slice(previous + 1, Math.max(last, 0)).length;
  }

  clear(): void { this.attempts.clear(); this.privileges.clear(); }
}

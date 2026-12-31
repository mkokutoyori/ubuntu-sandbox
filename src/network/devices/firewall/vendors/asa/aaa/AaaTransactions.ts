import type { AaaGroup, AaaServer } from './AaaGroups';

const TIMED_REACTIVATION_MS = 30_000;

export type AttemptFailure = 'silent' | 'refused';

export type Attempt<T> = { readonly answer: T } | { readonly failure: AttemptFailure };

export interface AaaTransactionPorts {
  now(): number;
  fallsBackToLocal(group: AaaGroup): boolean;
  marked(group: AaaGroup, server: AaaServer, state: 'FAILED' | 'ACTIVE'): void;
}

export class AaaTransactions {
  constructor(private readonly ports: AaaTransactionPorts) {}

  async run<T>(group: AaaGroup, attempt: (server: AaaServer) => Promise<Attempt<T>>): Promise<T | undefined> {
    this.reactivateDue(group);
    let again = group.servers.length === 1;
    for (const server of group.servers) {
      while (server.active) {
        const outcome = await this.once(server, attempt);
        if ('answer' in outcome) return outcome.answer;
        if (outcome.failure !== 'refused' && server.failures < group.maxFailures) continue;
        this.fail(group, server);
        if (outcome.failure !== 'refused' || !again) break;
        again = false;
        this.reactivate(group, server);
      }
    }
    return undefined;
  }

  async once<T>(server: AaaServer, attempt: (server: AaaServer) => Promise<Attempt<T>>): Promise<Attempt<T>> {
    server.statistics.pending++;
    const outcome = await attempt(server);
    server.statistics.pending = Math.max(0, server.statistics.pending - 1);
    const succeeded = 'answer' in outcome;
    server.lastTransaction = { succeeded, at: this.ports.now() };
    if (succeeded) server.failures = 0;
    else {
      server.failures++;
      server.statistics.timeouts++;
    }
    return outcome;
  }

  async everyServer(group: AaaGroup, attempt: (server: AaaServer) => Promise<Attempt<unknown>>): Promise<void> {
    this.reactivateDue(group);
    await Promise.all(group.servers.filter((server) => server.active).map(async (server) => {
      const outcome = await this.once(server, attempt);
      if ('failure' in outcome && (outcome.failure === 'refused' || server.failures >= group.maxFailures)) this.fail(group, server);
    }));
  }

  private fail(group: AaaGroup, server: AaaServer): void {
    server.fail(this.ports.now());
    if (group.servers.every((each) => !each.active)) group.exhaustedAt = this.ports.now();
    this.ports.marked(group, server, 'FAILED');
  }

  private reactivate(group: AaaGroup, server: AaaServer): void {
    server.reactivate();
    group.exhaustedAt = undefined;
    this.ports.marked(group, server, 'ACTIVE');
  }

  reactivateDue(group: AaaGroup): void {
    const now = this.ports.now();
    const { reactivation } = group;
    if (reactivation.mode === 'timed' || group.simultaneousAccounting) {
      for (const server of group.servers) if (server.failedAt !== undefined && now - server.failedAt >= TIMED_REACTIVATION_MS) this.reactivate(group, server);
      return;
    }
    if (group.servers.length === 0 || group.servers.some((server) => server.active)) return;
    const asleepUntil = this.ports.fallsBackToLocal(group) ? (group.exhaustedAt ?? now) + reactivation.deadtimeMinutes * 60_000 : 0;
    if (now >= asleepUntil) for (const server of group.servers) this.reactivate(group, server);
  }
}

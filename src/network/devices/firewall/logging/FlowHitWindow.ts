import type { SecurityRule } from '../model/SecurityRule';
import type { FirewallLogFacts } from './SyslogCatalog';

interface Window {
  readonly startedAt: number;
  hits: number;
}

export class FlowHitWindow {
  private readonly windows = new WeakMap<SecurityRule, Map<string, Window>>();

  record(rule: SecurityRule, facts: FirewallLogFacts, now: number, intervalSec: number): number | undefined {
    const flows = this.windows.get(rule) ?? new Map<string, Window>();
    this.windows.set(rule, flows);
    const key = [facts.protocol, facts.sourceIP, facts.sourcePort, facts.destinationIP, facts.destinationPort].join('|');
    const open = flows.get(key);
    if (open === undefined) {
      flows.set(key, { startedAt: now, hits: 0 });
      return 1;
    }
    open.hits++;
    if (now - open.startedAt < intervalSec * 1000) return undefined;
    flows.set(key, { startedAt: now, hits: 0 });
    return open.hits;
  }
}

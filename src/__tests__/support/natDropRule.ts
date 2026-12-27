import type { LinuxIptablesManager } from '@/network/devices/linux/LinuxIptablesManager';

interface NetfilterEngines {
  readonly iptables: LinuxIptablesManager;
  readonly ip6tables: LinuxIptablesManager;
}

export const isNatDrop = (rule: string): boolean => / -j DROP$/.test(rule);

export function loadNatDropAsNftWould(machine: object, rule: string, family: 4 | 6 = 4): void {
  const { executor } = machine as unknown as { executor: NetfilterEngines };
  const engine = family === 6 ? executor.ip6tables : executor.iptables;
  const [verb, chain, ...rest] = rule.split(' ');
  const position = verb === '-I' && /^\d+$/.test(rest[0]) ? Number(rest.shift()) : 1;
  const parsed = engine.parseRule(rest);
  if (typeof parsed === 'string') throw new Error(parsed);
  const placed = verb === '-I' ? engine.insertRule('nat', chain, position, parsed) : engine.appendRule('nat', chain, parsed);
  if (!placed) throw new Error(`no chain ${chain} in nat`);
}

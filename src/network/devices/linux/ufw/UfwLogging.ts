export type UfwLogLevel = 'off' | 'low' | 'medium' | 'high' | 'full';

const LEVELS: Readonly<Record<UfwLogLevel, number>> = { off: 0, low: 100, medium: 200, high: 300, full: 400 };

export const isLogLevel = (level: string | undefined): level is UfwLogLevel => level !== undefined && level in LEVELS;

export interface LoggingRule {
  readonly chain: string;
  readonly words: readonly string[];
  readonly deletedFirst?: boolean;
}

export interface UfwChains {
  readonly before: readonly string[];
  readonly user: readonly string[];
  readonly after: readonly string[];
  readonly misc: readonly string[];
}

export function loggingChains(usesIpv6: boolean): UfwChains {
  const prefixes = usesIpv6 ? ['ufw', 'ufw6'] : ['ufw'];
  const at = (place: string): string[] => prefixes.flatMap((prefix) => ['input', 'output', 'forward'].map((hook) => `${prefix}-${place}-logging-${hook}`));
  return {
    before: at('before'), user: at('user'), after: at('after'),
    misc: prefixes.flatMap((prefix) => [`${prefix}-logging-deny`, `${prefix}-logging-allow`]),
  };
}

const LIMIT = ['-m', 'limit', '--limit', '3/min', '--limit-burst', '10'];

export function loggingRules(level: UfwLogLevel, chains: UfwChains, policyOf: (hook: 'input' | 'output' | 'forward') => string): LoggingRule[] {
  if (level === 'off') return chains.user.map((chain) => ({ chain, words: ['-I', chain, '-j', 'RETURN'], deletedFirst: true }));
  const rank = LEVELS[level];
  const limited = rank < LEVELS.high ? LIMIT : [];
  const log = (operation: '-A' | '-I', chain: string, prefix: string, ...more: readonly string[]): LoggingRule =>
    ({ chain, words: [operation, chain, '-j', 'LOG', '--log-prefix', prefix, ...more] });
  const rules: LoggingRule[] = chains.user.map((chain) => ({ chain, words: ['-D', chain, '-j', 'RETURN'] }));
  for (const chain of chains.after) {
    const hook = (['input', 'output', 'forward'] as const).find((name) => chain.endsWith(name)) ?? 'input';
    if (['reject', 'deny'].includes(policyOf(hook))) rules.push(log('-A', chain, '[UFW BLOCK] ', ...limited));
    else if (rank >= LEVELS.medium) rules.push(log('-A', chain, '[UFW ALLOW] ', ...limited));
  }
  for (const chain of chains.misc) {
    const isDeny = chain.endsWith('deny');
    if (isDeny) {
      const invalid = ['-m', 'conntrack', '--ctstate', 'INVALID', '-j'];
      rules.push({
        chain,
        words: rank < LEVELS.medium ? ['-I', chain, ...invalid, 'RETURN', ...limited]
          : ['-A', chain, ...invalid, 'LOG', '--log-prefix', '[UFW AUDIT INVALID] ', ...limited],
      });
    }
    rules.push(log('-A', chain, isDeny ? '[UFW BLOCK] ' : '[UFW ALLOW] ', ...limited));
  }
  if (rank < LEVELS.medium) return rules;
  const audited = rank < LEVELS.high ? ['-m', 'conntrack', '--ctstate', 'NEW', ...LIMIT] : rank < LEVELS.full ? LIMIT : [];
  return [...rules, ...chains.before.map((chain) => log('-I', chain, '[UFW AUDIT] ', ...audited))];
}

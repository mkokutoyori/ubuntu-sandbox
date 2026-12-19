export type UfwPolicyTarget = 'ACCEPT' | 'DROP' | 'REJECT';
export type UfwLogLevel = 'off' | 'low' | 'medium' | 'high' | 'full';

export interface UfwPolicies {
  readonly input: UfwPolicyTarget;
  readonly output: UfwPolicyTarget;
  readonly forward: UfwPolicyTarget;
}

const HOOKS = ['input', 'output', 'forward'] as const;

const LOG_LEVEL_RANK: Readonly<Record<UfwLogLevel, number>> = { off: 0, low: 100, medium: 200, high: 300, full: 400 };

export const UFW_FLUSHED_CHAINS: readonly string[] = [
  'ufw-logging-deny', 'ufw-logging-allow', 'ufw-not-local', 'ufw-user-logging-input', 'ufw-user-limit-accept', 'ufw-user-limit',
  'ufw-skip-to-policy-input', 'ufw-reject-input', 'ufw-after-logging-input', 'ufw-after-input', 'ufw-user-input',
  'ufw-before-input', 'ufw-before-logging-input', 'ufw-skip-to-policy-forward', 'ufw-reject-forward', 'ufw-after-logging-forward',
  'ufw-after-forward', 'ufw-user-logging-forward', 'ufw-user-forward', 'ufw-before-forward', 'ufw-before-logging-forward',
  'ufw-track-forward', 'ufw-track-output', 'ufw-track-input', 'ufw-skip-to-policy-output', 'ufw-reject-output',
  'ufw-after-logging-output', 'ufw-after-output', 'ufw-user-logging-output', 'ufw-user-output', 'ufw-before-output',
  'ufw-before-logging-output',
];

export const UFW_DELETED_CHAINS: readonly string[] = [
  'ufw-logging-deny', 'ufw-logging-allow', 'ufw-not-local', 'ufw-user-logging-input', 'ufw-user-logging-output',
  'ufw-user-logging-forward', 'ufw-user-limit-accept', 'ufw-user-limit', 'ufw-user-input', 'ufw-user-forward', 'ufw-user-output',
  'ufw-skip-to-policy-input', 'ufw-skip-to-policy-output', 'ufw-skip-to-policy-forward',
];

const PRIMARY_CHAINS: readonly string[] = [
  'ufw-before-logging-input', 'ufw-before-logging-output', 'ufw-before-logging-forward',
  'ufw-before-input', 'ufw-before-output', 'ufw-before-forward',
  'ufw-after-input', 'ufw-after-output', 'ufw-after-forward',
  'ufw-after-logging-input', 'ufw-after-logging-output', 'ufw-after-logging-forward',
  'ufw-reject-input', 'ufw-reject-output', 'ufw-reject-forward',
  'ufw-track-input', 'ufw-track-output', 'ufw-track-forward',
];

const BUILTIN_OF: Readonly<Record<typeof HOOKS[number], string>> = { input: 'INPUT', output: 'OUTPUT', forward: 'FORWARD' };

const table = (lines: readonly string[]): string => ['*filter', ...lines, 'COMMIT', ''].join('\n');

export function ufwPrimaryChains(): string {
  const jumps = HOOKS.flatMap((hook) => ['before-logging', 'before', 'after', 'after-logging', 'reject', 'track']
    .map((stage) => `-A ${BUILTIN_OF[hook]} -j ufw-${stage}-${hook}`));
  return table([...PRIMARY_CHAINS.map((chain) => `:${chain} - [0:0]`), ...jumps]);
}

export function ufwPolicyChains(policies: UfwPolicies): string {
  const lines: string[] = [];
  for (const hook of HOOKS) {
    if (policies[hook] === 'REJECT') lines.push(`-A ufw-reject-${hook} -j REJECT`);
  }
  for (const hook of HOOKS) {
    if (policies[hook] !== 'ACCEPT') continue;
    lines.push(`-A ufw-track-${hook} -p tcp -m conntrack --ctstate NEW -j ACCEPT`, `-A ufw-track-${hook} -p udp -m conntrack --ctstate NEW -j ACCEPT`);
  }
  lines.push(':ufw-logging-deny - [0:0]', ':ufw-logging-allow - [0:0]');
  lines.push(...HOOKS.map((hook) => `:ufw-skip-to-policy-${hook} - [0:0]`));
  lines.push(...HOOKS.map((hook) => `-A ufw-skip-to-policy-${hook} -j ${policies[hook]}`));
  return table(lines);
}

export function ufwUserChains(): string {
  return table([
    ...HOOKS.map((hook) => `:ufw-user-${hook} - [0:0]`),
    ...HOOKS.map((hook) => `:ufw-user-logging-${hook} - [0:0]`),
    ':ufw-user-limit - [0:0]', ':ufw-user-limit-accept - [0:0]',
  ]);
}

export function ufwUserJumps(): string {
  return table(HOOKS.map((hook) => `-A ufw-before-${hook} -j ufw-user-${hook}`));
}

export function ufwBuiltinPolicies(policies: UfwPolicies): string {
  const builtin = (target: UfwPolicyTarget): string => (target === 'REJECT' ? 'DROP' : target);
  return table([`:INPUT ${builtin(policies.input)} [0:0]`, `:FORWARD ${builtin(policies.forward)} [0:0]`, `:OUTPUT ${builtin(policies.output)} [0:0]`]);
}

export function ufwRateLimitRules(level: UfwLogLevel): string[][] {
  const rules: string[][] = [];
  if (level !== 'off') rules.push(['-A', 'ufw-user-limit', '-m', 'limit', '--limit', '3/minute', '-j', 'LOG', '--log-prefix', '[UFW LIMIT BLOCK] ']);
  rules.push(['-A', 'ufw-user-limit', '-j', 'REJECT'], ['-A', 'ufw-user-limit-accept', '-j', 'ACCEPT']);
  return rules;
}

export function ufwLoggingRules(level: UfwLogLevel, policies: UfwPolicies): string[][] {
  const rank = LOG_LEVEL_RANK[level];
  const rules: string[][] = [];
  const userChains = HOOKS.map((hook) => `ufw-user-logging-${hook}`);
  if (level === 'off') {
    for (const chain of userChains) rules.push(['-I', chain, '-j', 'RETURN']);
    return rules;
  }
  for (const chain of userChains) rules.push(['-D', chain, '-j', 'RETURN']);
  const limit = ['-m', 'limit', '--limit', '3/min', '--limit-burst', '10'];
  const limited = rank < LOG_LEVEL_RANK.high ? limit : [];
  for (const hook of HOOKS) {
    const chain = `ufw-after-logging-${hook}`;
    if (policies[hook] === 'REJECT' || policies[hook] === 'DROP') {
      rules.push(['-A', chain, '-j', 'LOG', '--log-prefix', '[UFW BLOCK] ', ...limited]);
    } else if (rank >= LOG_LEVEL_RANK.medium) {
      rules.push(['-A', chain, '-j', 'LOG', '--log-prefix', '[UFW ALLOW] ', ...limited]);
    }
  }
  for (const chain of ['ufw-logging-deny', 'ufw-logging-allow']) {
    const prefix = chain.endsWith('allow') ? '[UFW ALLOW] ' : '[UFW BLOCK] ';
    if (chain.endsWith('deny')) {
      rules.push(rank < LOG_LEVEL_RANK.medium
        ? ['-I', chain, '-m', 'conntrack', '--ctstate', 'INVALID', '-j', 'RETURN', ...limited]
        : ['-A', chain, '-m', 'conntrack', '--ctstate', 'INVALID', '-j', 'LOG', '--log-prefix', '[UFW AUDIT INVALID] ', ...limited]);
    }
    rules.push(['-A', chain, '-j', 'LOG', '--log-prefix', prefix, ...limited]);
  }
  if (rank >= LOG_LEVEL_RANK.medium) {
    const audit = rank < LOG_LEVEL_RANK.high ? ['-m', 'conntrack', '--ctstate', 'NEW', ...limit] : rank < LOG_LEVEL_RANK.full ? limit : [];
    for (const hook of HOOKS) rules.push(['-I', `ufw-before-logging-${hook}`, '-j', 'LOG', '--log-prefix', '[UFW AUDIT] ', ...audit]);
  }
  return rules;
}

export function setUfwDefault(text: string, option: string, value: string): string {
  const lines = text.split('\n');
  const trailing = lines[lines.length - 1] === '' ? lines.pop() : undefined;
  let found = false;
  const edited = lines.map((line) => {
    if (!line.startsWith(`${option}=`)) return line;
    found = true;
    return `${option}=${value}`;
  });
  if (!found) edited.push(`${option}=${value}`);
  return [...edited, ...(trailing === undefined ? [] : [trailing])].join('\n');
}

export const UFW_SHARED_RULES_DIRECTORY = '/usr/share/ufw/iptables';

export const UFW_RULES_FILES: readonly string[] = [
  '/etc/ufw/user.rules', '/etc/ufw/before.rules', '/etc/ufw/after.rules',
  '/etc/ufw/user6.rules', '/etc/ufw/before6.rules', '/etc/ufw/after6.rules',
];

const UFW_WRAP_WIDTH = 75;

export function wrapUfwText(text: string): string {
  return text.split(' ').reduce((line, word) => {
    const column = line.length - line.lastIndexOf('\n') - 1;
    const breaks = column + word.split('\n', 1)[0].length >= UFW_WRAP_WIDTH;
    return `${line}${breaks ? '\n' : ' '}${word}`;
  });
}

export const UFW_PROCEED = 'Proceed with operation (y|n)? ';

export function ufwAnswerIsYes(answer: string): boolean {
  return ['y', 'yes'].includes(answer.trim().toLowerCase());
}

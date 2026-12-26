import type { LoggingRule, UfwLogLevel } from './UfwLogging';
import { escapedProfile, UfwRule } from './UfwRule';
import { UfwError } from './UfwErrors';
import type { ServicePortLookup } from './UfwServices';

export type ChainPrefix = 'ufw' | 'ufw6';
export type ChainSuffix = 'input' | 'output' | 'forward';

export const USER_LIMIT_LOG: readonly string[] = ['-m', 'limit', '--limit', '3/minute', '-j', 'LOG', '--log-prefix'];
export const USER_LIMIT_LOG_TEXT = '[UFW LIMIT BLOCK]';

const LOG_LIMIT = '-m limit --limit 3/min --limit-burst 10';
const LOGGED_TARGET = /^(.*)-j ([A-Z]+)_log(-all)?(.*)$/;
const CHAIN_OPERATION = /(-A|-D) ([a-zA-Z0-9-]+)/;
const LIMIT_TARGET = / -j LIMIT/;
const TUPLE = /^### tuple ###\s*/;

export const chainSuffixOf = (rule: UfwRule): ChainSuffix => (rule.forward ? 'forward' : rule.direction === 'out' ? 'output' : 'input');

function byProtocol(formatted: string): string[] {
  if (!formatted.includes('-p all ')) return [formatted];
  if (!formatted.includes('port ')) return [formatted.replace('-p all ', '')];
  const tcp = formatted.replace(/-j (REJECT(_log(-all)?)?)/, '-j $1 --reject-with tcp-reset').replace('-p all ', '-p tcp ');
  return [tcp, formatted.replace('-p all ', '-p udp ')];
}

function withLogging(formatted: string, prefix: ChainPrefix, suffix: ChainSuffix): string[] {
  const logged = LOGGED_TARGET.exec(formatted);
  if (logged === null) return [formatted];
  const [, match, target, all, rest] = logged;
  const label = { ACCEPT: 'ALLOW', LIMIT: 'LIMIT' }[target] ?? 'BLOCK';
  const state = all === undefined ? '-m conntrack --ctstate NEW ' : '';
  const chain = `${prefix}-user-logging-${suffix}`;
  const inChain = (rule: string): string => rule.replace(CHAIN_OPERATION, `$1 ${chain}`);
  return [
    inChain(`${match}${state}${LOG_LIMIT} -j LOG --log-prefix "[UFW ${label}] "`),
    inChain(`${match}-j RETURN`),
    `${match}-j ${chain}`,
    `${match}-j ${target}${rest}`,
  ];
}

function withRateLimit(formatted: string, prefix: ChainPrefix): string[] {
  if (!LIMIT_TARGET.test(formatted)) return [formatted];
  return [
    formatted.replace(LIMIT_TARGET, ' -m conntrack --ctstate NEW -m recent --set'),
    formatted.replace(LIMIT_TARGET, ` -m conntrack --ctstate NEW -m recent --update --seconds 30 --hitcount 6 -j ${prefix}-user-limit`),
    formatted.replace(LIMIT_TARGET, ` -j ${prefix}-user-limit-accept`),
  ];
}

export function iptablesRulesOf(rule: UfwRule, prefix: ChainPrefix): string[] {
  const suffix = chainSuffixOf(rule);
  return byProtocol(`-A ${prefix}-user-${suffix} ${rule.format()}`)
    .flatMap((formatted) => withLogging(formatted, prefix, suffix))
    .flatMap((formatted) => withRateLimit(formatted, prefix));
}

export function wordsOfIptablesRule(formatted: string): string[] {
  const split = (text: string): string[] => text.split(/\s+/).filter((word) => word !== '');
  const prefixed = /^(.*) --log-prefix "(.* )"(.*)$/.exec(formatted);
  return prefixed === null ? split(formatted) : [...split(prefixed[1]), '--log-prefix', prefixed[2], ...split(prefixed[3])];
}

function tupleOf(rule: UfwRule): string {
  const { interfaceIn, interfaceOut, direction } = rule;
  const action = `${rule.forward ? 'route:' : ''}${rule.action}${rule.logtype === '' ? '' : `_${rule.logtype}`}`;
  const interfaces = interfaceIn === '' && interfaceOut === '' ? direction
    : interfaceIn !== '' && interfaceOut !== '' ? `in_${interfaceIn}!out_${interfaceOut}` : `${direction}_${interfaceIn === '' ? interfaceOut : interfaceIn}`;
  const profile = (name: string): string => (name === '' ? '-' : escapedProfile(name));
  const profiles = rule.isApplicationRule ? [profile(rule.dapp), profile(rule.sapp)] : [];
  const fields = [action, rule.protocol, rule.dport, rule.dst, rule.sport, rule.src, ...profiles, interfaces];
  return `### tuple ### ${fields.join(' ')}${rule.comment === '' ? '' : ` comment=${rule.comment}`}`;
}

export interface RulesFileFacts {
  readonly prefix: ChainPrefix;
  readonly rateLimits: boolean;
  readonly level: UfwLogLevel;
  readonly logging: readonly LoggingRule[];
}

export function rulesFileText(rules: readonly UfwRule[], { prefix, rateLimits, level, logging }: RulesFileFacts): string {
  const chains = [
    'user-input', 'user-output', 'user-forward', 'before-logging-input', 'before-logging-output', 'before-logging-forward',
    'user-logging-input', 'user-logging-output', 'user-logging-forward', 'after-logging-input', 'after-logging-output', 'after-logging-forward',
    'logging-deny', 'logging-allow', ...(rateLimits ? ['user-limit', 'user-limit-accept'] : []),
  ];
  const lines = ['*filter', ...chains.map((chain) => `:${prefix}-${chain} - [0:0]`), '### RULES ###'];
  for (const rule of rules) lines.push('', tupleOf(rule), ...iptablesRulesOf(rule, prefix));
  lines.push('', '### END RULES ###', '', '### LOGGING ###');
  for (const { chain, words } of logging) {
    if (words[0] !== '-D' && chain.startsWith(`${prefix}-`)) lines.push(words.join(' ').replace(/\[/g, '"[').replace(/\] /g, '] "'));
  }
  lines.push('### END LOGGING ###');
  if (rateLimits) {
    lines.push('', '### RATE LIMITING ###');
    if (level !== 'off') lines.push(`-A ${prefix}-user-limit ${USER_LIMIT_LOG.join(' ')} "${USER_LIMIT_LOG_TEXT} "`);
    lines.push(`-A ${prefix}-user-limit -j REJECT`, `-A ${prefix}-user-limit-accept -j ACCEPT`, '### END RATE LIMITING ###');
  }
  return `${[...lines, 'COMMIT'].join('\n')}\n`;
}

interface TupleInterfaces {
  readonly direction: string;
  readonly interfaceIn: string;
  readonly interfaceOut: string;
}

const afterUnderscore = (text: string): string => text.slice(text.indexOf('_') + 1);

function interfacesOf(field: string): TupleInterfaces | null {
  const direction = field.split('_')[0];
  if (!field.includes('_')) return { direction, interfaceIn: '', interfaceOut: '' };
  if (field.includes('!') && /in_\w+/.test(field) && /out_\w+/.test(field)) {
    const [first, second] = field.split('!');
    return { direction, interfaceIn: afterUnderscore(first), interfaceOut: afterUnderscore(second) };
  }
  if (field.startsWith('in_')) return { direction, interfaceIn: afterUnderscore(field), interfaceOut: '' };
  if (field.startsWith('out_')) return { direction, interfaceIn: '', interfaceOut: afterUnderscore(field) };
  return null;
}

export function readRulesText(text: string, v6: boolean, services: ServicePortLookup, warn: (message: string) => void): UfwRule[] {
  const rules: UfwRule[] = [];
  for (const original of text.split('\n')) {
    const [line, comment = ''] = original.split(' comment=');
    if (!TUPLE.test(line)) continue;
    const tuple = line.replace(TUPLE, '');
    const fields = tuple.trim().split(/\s+/);
    const shown = `${tuple}${original.includes(' comment=') ? '' : '\n'}`;
    if (fields.length < 6 || fields.length > 9) {
      warn(`Skipping malformed tuple (bad length): ${shown}`);
      continue;
    }
    const interfaces = fields.length % 2 === 0 ? { direction: 'in', interfaceIn: '', interfaceOut: '' } : interfacesOf(fields[fields.length - 1]);
    if (interfaces === null) {
      warn(`Skipping malformed tuple (iface): ${shown}`);
      continue;
    }
    try {
      const [action, protocol, port, destination, sourcePort, source, dapp = '-', sapp = '-'] = fields;
      const forward = action.includes(':');
      const rule = new UfwRule(forward ? action.split(':')[1] : action, protocol, services, {
        port, destination, sourcePort, source, direction: interfaces.direction, forward, comment: comment.trim(),
      });
      if (fields.length >= 8) {
        if (dapp !== '-') rule.dapp = dapp.replace(/%20/g, ' ');
        if (sapp !== '-') rule.sapp = sapp.replace(/%20/g, ' ');
      }
      if (interfaces.interfaceIn !== '') rule.setInterface('in', interfaces.interfaceIn);
      if (interfaces.interfaceOut !== '') rule.setInterface('out', interfaces.interfaceOut);
      rule.setV6(v6);
      rules.push(rule);
    } catch (error) {
      if (!(error instanceof UfwError)) throw error;
      warn(`Skipping malformed tuple: ${shown}`);
    }
  }
  return rules;
}

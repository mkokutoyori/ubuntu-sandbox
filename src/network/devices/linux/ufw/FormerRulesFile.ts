import type { VirtualFileSystem } from '../VirtualFileSystem';
import { isLogLevel, loggingChains, loggingRules, type UfwLogLevel } from './UfwLogging';
import { UfwRule } from './UfwRule';
import { rulesFileText, wordsOfIptablesRule } from './UfwRulesText';
import { hexOf } from './UfwCommandLine';
import { UfwError } from './UfwErrors';

const RULES_PATHS: ReadonlyMap<string, boolean> = new Map([['/etc/ufw/user.rules', false], ['/etc/ufw/user6.rules', true]]);
const FORMER_MARK = '### default incoming: ';
const ACTIONS: Readonly<Record<string, string>> = { ACCEPT: 'allow', DROP: 'deny', REJECT: 'reject' };
const COMMENT = / -m comment --comment '(.*)'$/;

export const holdsFormerUfwRules = (path: string, text: string): boolean => RULES_PATHS.has(path) && text.includes(`\n${FORMER_MARK}`);

function matchesOf(words: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, string[]>();
  for (let at = 0; at + 1 < words.length; at++) if (words[at].startsWith('-')) found.set(words[at], [...(found.get(words[at]) ?? []), words[at + 1]]);
  return found;
}

function loggedCriteria(lines: readonly string[]): ReadonlyMap<string, string> {
  const logged = new Map<string, string>();
  for (const line of lines) {
    const match = /^-A \S+-user-logging-(\w+) (.*?) ?(-m conntrack --ctstate NEW )?-m limit .* -j LOG /.exec(line);
    if (match !== null) logged.set(`${match[1]} ${match[2]}`, match[3] === undefined ? 'log-all' : 'log');
  }
  return logged;
}

function ruleOf(line: string, logged: ReadonlyMap<string, string>, v6: boolean): UfwRule | null {
  const chain = /^-A \S+-user-(input|output|forward) (.*)$/.exec(line);
  if (chain === null) return null;
  const [, hook, rest] = chain;
  const comment = COMMENT.exec(rest)?.[1] ?? '';
  const spoken = rest.replace(COMMENT, '');
  const matches = matchesOf(wordsOfIptablesRule(spoken));
  const target = matches.get('-j')?.[0] ?? '';
  const action = target.endsWith('-user-limit-accept') ? 'limit' : ACTIONS[target];
  if (action === undefined) return null;
  const protocols = matches.get('-p') ?? [];
  const logtype = logged.get(`${hook} ${spoken.replace(/ ?-j \S+$/, '')}`);
  const direction = hook === 'output' ? 'out' : 'in';
  const rule = new UfwRule(logtype === undefined ? action : `${action}_${logtype}`, protocols.length === 1 ? protocols[0] : 'any', () => null, {
    port: matches.get('--dport')?.[0], sourcePort: matches.get('--sport')?.[0], forward: hook === 'forward', direction, comment: hexOf(comment),
  });
  rule.setV6(v6);
  const [source] = matches.get('-s') ?? [];
  const [destination] = matches.get('-d') ?? [];
  if (source !== undefined) rule.setSource(source);
  if (destination !== undefined) rule.setDestination(destination);
  const [entering] = matches.get('-i') ?? [];
  const [leaving] = matches.get('-o') ?? [];
  if (entering !== undefined) rule.setInterface('in', entering);
  if (leaving !== undefined) rule.setInterface('out', leaving);
  return rule;
}

function levelIn(vfs: VirtualFileSystem): UfwLogLevel {
  const level = /^LOGLEVEL=(\w+)$/m.exec(vfs.readFile('/etc/ufw/ufw.conf') ?? '')?.[1];
  return isLogLevel(level) ? level : 'low';
}

export function rewriteFormerUfwRules(vfs: VirtualFileSystem): void {
  for (const [path, v6] of RULES_PATHS) {
    const text = vfs.readFile(path);
    if (text === null || !holdsFormerUfwRules(path, text)) continue;
    const lines = text.split('\n');
    const logged = loggedCriteria(lines);
    const rules = lines.flatMap((line) => {
      try {
        return ruleOf(line, logged, v6) ?? [];
      } catch (error) {
        if (error instanceof UfwError) return [];
        throw error;
      }
    });
    const policies = vfs.readFile('/etc/default/ufw') ?? '';
    const policyOf = (hook: string): string => {
      const policy = new RegExp(`^DEFAULT_${hook.toUpperCase()}_POLICY="?(\\w+)`, 'm').exec(policies)?.[1].toLowerCase();
      return policy === 'accept' ? 'allow' : policy === 'reject' ? 'reject' : 'deny';
    };
    const level = levelIn(vfs);
    const logging = loggingRules(level, loggingChains(true), policyOf);
    vfs.writeFile(path, rulesFileText(rules, { prefix: v6 ? 'ufw6' : 'ufw', rateLimits: true, level, logging }), 0, 0, 0o027);
  }
}

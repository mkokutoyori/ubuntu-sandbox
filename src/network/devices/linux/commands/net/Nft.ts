import type { LinuxIptablesManager } from '../../LinuxIptablesManager';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { NFT_HELP, NFT_LONG_OPTIONS, NFT_LONG_VERSION, NFT_OPTSTRING, NFT_VERSION } from './NftOptions';

interface NftResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const FAMILIES: ReadonlySet<string> = new Set(['ip', 'ip6', 'inet', 'arp', 'bridge', 'netdev']);
const COMMAND_WORDS: ReadonlySet<string> = new Set([
  'add', 'create', 'insert', 'replace', 'delete', 'get', 'list', 'reset', 'flush', 'import', 'export', 'monitor', 'describe', 'rename', 'table',
  'chain', 'rule', 'set', 'map', 'define', 'include', 'undefine', 'redefine',
]);
const PERFORMED_SWITCHES: ReadonlySet<string> = new Set(['n']);
const NOT_ROOT = 'Operation not permitted (you must be root)';

const said = (output: string): NftResult => ({ output, stderr: '', exitCode: 0 });
const failed = (stderr: string): NftResult => ({ output: '', stderr, exitCode: 1 });
const unsupported = (what: string): NftResult => failed(`nft: ${what} is not supported by this simulator`);

const underlined = (problem: string, line: string, from: number, length = 1): string =>
  `Error: ${problem}\n${line}\n${' '.repeat(from)}${'^'.repeat(length)}`;

function enginesOf(ctx: LinuxCommandContext, family: string | null): LinuxIptablesManager[] {
  const { iptables, ip6tables } = ctx.executor;
  return family === null ? [iptables, ip6tables] : family === 'ip' ? [iptables] : family === 'ip6' ? [ip6tables] : [];
}

function evaluate(ctx: LinuxCommandContext, words: readonly string[]): NftResult {
  const line = words.join(' ');
  const [verb, object, ...rest] = line.split(/\s+/).filter(Boolean);
  const privileged = ctx.executor.holdsCapability('CAP_NET_ADMIN');
  if (!COMMAND_WORDS.has(verb) && object === undefined) {
    const problem = underlined('syntax error, unexpected newline, expecting string or last', line, line.length);
    return failed([...(privileged ? [] : [NOT_ROOT]), problem].join('\n'));
  }
  if (!privileged) return failed(`${NOT_ROOT}\nnetlink: Error: cache initialization failed: Operation not permitted`);
  const family = rest[0] !== undefined && FAMILIES.has(rest[0]) ? rest[0] : null;
  const operands = family === null ? rest : rest.slice(1);
  const joined = (texts: readonly string[]): NftResult => said(texts.filter(Boolean).join('\n'));
  if (verb === 'list' && object === 'ruleset' && operands.length === 0) {
    return joined(enginesOf(ctx, family).map((engine) => engine.listRuleset()));
  }
  if (verb === 'list' && object === 'tables' && operands.length === 0) {
    return joined(enginesOf(ctx, family).map((engine) => engine.nftTableNames().map((name) => `table ${engine.family === 6 ? 'ip6' : 'ip'} ${name}`).join('\n')));
  }
  if (verb === 'list' && object === 'table' && operands.length === 1) {
    const [engine] = enginesOf(ctx, family ?? 'ip');
    if (engine === undefined || !engine.nftTableNames().includes(operands[0])) {
      return failed(underlined('No such file or directory', line, line.lastIndexOf(operands[0]), operands[0].length));
    }
    return said(engine.listRuleset(operands[0]));
  }
  if (verb === 'flush' && object === 'ruleset' && operands.length === 0) {
    for (const engine of enginesOf(ctx, family)) engine.forgetRuleset();
    return said('');
  }
  return unsupported(`\`${line}'`);
}

function nft(ctx: LinuxCommandContext, args: readonly string[]): NftResult {
  const words: string[] = [];
  for (const token of shortOptions(args, NFT_OPTSTRING, NFT_LONG_OPTIONS)) {
    if (token.kind === 'operand') words.push(token.value);
    else if (token.kind !== 'option') return failed(getoptDiagnostic('nft', token));
    else if (token.letter === 'h') return said(NFT_HELP);
    else if (token.letter === 'v') return said(NFT_VERSION);
    else if (token.letter === 'V') return said(NFT_LONG_VERSION);
    else if (!PERFORMED_SWITCHES.has(token.letter)) return unsupported(`option -${token.letter}`);
  }
  return words.length === 0 ? failed('nft: no command specified') : evaluate(ctx, words);
}

export const nftCommand: LinuxCommand = {
  name: 'nft',
  package: 'nftables',
  needsNetworkContext: true,
  ownsHelpOption: true,
  usage: 'nft [ options ] [ cmds... ]',
  run(ctx: LinuxCommandContext, args: string[]): string {
    const { output, stderr } = nft(ctx, args);
    return [output, stderr].filter(Boolean).join('\n');
  },
  runWithStatus: (ctx: LinuxCommandContext, args: string[]): Promise<NftResult> => Promise.resolve(nft(ctx, args)),
};

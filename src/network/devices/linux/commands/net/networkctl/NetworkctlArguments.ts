import { parseJsonArgument, type JsonFormat } from '../../../systemd/JsonArgument';
import { safeAtoi } from '../../../systemd/SafeNumbers';
import type { SystemdPalette } from '../../../systemd/SystemdColors';
import { getoptDiagnostic, shortOptions, type LongOption } from '../../Getopt';
import { networkctlHelp } from './NetworkctlHelp';

export interface NetworkctlSettings {
  legend: boolean;
  all: boolean;
  stats: boolean;
  full: boolean;
  pager: boolean;
  lines: number;
  json: JsonFormat;
}

export type NetworkctlInvocation =
  | { readonly kind: 'print'; readonly text: string }
  | { readonly kind: 'version' }
  | { readonly kind: 'fail'; readonly message: string }
  | { readonly kind: 'run'; readonly settings: Readonly<NetworkctlSettings>; readonly call: readonly string[] };

const DEFAULT_LINES = 10;
const SHORT_OPTIONS = 'hasln:';
const flag = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: true });
const LONG_OPTIONS: readonly LongOption[] = [
  flag('help', 'h'), flag('version'), flag('no-pager'), flag('no-legend'), flag('all', 'a'), flag('stats', 's'), flag('full', 'l'), valued('lines', 'n'), valued('json'),
];
const LONG_NAME_OF: Readonly<Record<string, string>> = { h: 'help', a: 'all', s: 'stats', l: 'full', n: 'lines' };

export function readNetworkctlArguments(args: readonly string[], program: string, palette: SystemdPalette): NetworkctlInvocation {
  const settings: NetworkctlSettings = { legend: true, all: false, stats: false, full: false, pager: true, lines: DEFAULT_LINES, json: 'off' };
  const call: string[] = [];
  for (const token of shortOptions(args, SHORT_OPTIONS, LONG_OPTIONS)) {
    if (token.kind === 'operand') {
      call.push(token.value);
      continue;
    }
    if (token.kind !== 'option') return { kind: 'fail', message: getoptDiagnostic(program, token) };
    const value = token.argument ?? '';
    switch (token.long ?? LONG_NAME_OF[token.letter]) {
      case 'help': return { kind: 'print', text: networkctlHelp(program, palette) };
      case 'version': return { kind: 'version' };
      case 'no-pager': settings.pager = false; break;
      case 'no-legend': settings.legend = false; break;
      case 'all': settings.all = true; break;
      case 'stats': settings.stats = true; break;
      case 'full': settings.full = true; break;
      case 'lines': {
        const lines = safeAtoi(value);
        if (typeof lines !== 'number' || lines < 0) return { kind: 'fail', message: `Failed to parse lines '${value}'` };
        settings.lines = lines;
        break;
      }
      case 'json': {
        const choice = parseJsonArgument(value);
        if (choice.kind === 'invalid') return { kind: 'fail', message: choice.message };
        if (choice.kind === 'help') return { kind: 'print', text: choice.text };
        settings.json = choice.format;
        break;
      }
    }
  }
  return { kind: 'run', settings, call };
}

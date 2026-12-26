import { getoptDiagnostic, shortOptions, type LongOption } from '@/network/devices/linux/commands/Getopt';
import { RERR, exitLine } from './RsyncErrors';
import { RSYNC_DAEMON_USAGE } from './RsyncUsage';

export interface RsyncDaemonRequest {
  readonly config: string | null;
  readonly port: number | null;
  readonly detaches: boolean;
}

const flag = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: true });

const OPTIONS: readonly LongOption[] = [
  flag('daemon'), flag('detach'), flag('no-detach'), flag('verbose', 'v'), flag('no-verbose'), flag('no-v'), flag('ipv4', '4'), flag('ipv6', '6'), flag('help', 'h'), flag('server'),
  valued('address'), valued('bwlimit'), valued('config'), valued('dparam', 'M'), valued('log-file'), valued('log-file-format'), valued('port'), valued('sockopts'), valued('protocol'), valued('temp-dir', 'T'),
];

export function parseRsyncDaemonArguments(args: readonly string[]): RsyncDaemonRequest | { output: string; stderr?: string; exitCode: number } {
  let config: string | null = null;
  let port: number | null = null;
  let detaches = true;
  for (const item of shortOptions(args, 'v46hM:T:', OPTIONS)) {
    if (item.kind === 'operand') continue;
    if (item.kind !== 'option') {
      const what = item.kind === 'unrecognized' ? `${item.token}: unknown option` : getoptDiagnostic('rsync', item).replace(/^rsync: /, '');
      return { output: '', stderr: `rsync: ${what} (in daemon mode)\n${exitLine(RERR.SYNTAX, 'main.c(1795)', 'client')}`, exitCode: RERR.SYNTAX };
    }
    const name = item.long ?? (item.letter === 'h' ? 'help' : '');
    if (name === 'help') return { output: RSYNC_DAEMON_USAGE, exitCode: 0 };
    if (name === 'config') config = item.argument ?? null;
    else if (name === 'port') port = Number(item.argument) || null;
    else if (name === 'no-detach') detaches = false;
  }
  return { config, port, detaches };
}

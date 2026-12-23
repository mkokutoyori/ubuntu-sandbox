import { formatTimestamp, systemdClock } from './SystemdTime';

export type PowerAction = 'halt' | 'poweroff' | 'reboot';

export type PowerRequest =
  | { readonly kind: 'now'; readonly action: PowerAction }
  | { readonly kind: 'later'; readonly action: PowerAction; readonly atMs: number; readonly dryRun: boolean }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'told'; readonly output: string; readonly stderr: string; readonly exitCode: number };

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const HALT_OPTIONS = 'pfwdnih';
const HALT_WORDS: Readonly<Record<PowerAction, string>> = { reboot: 'Reboot', poweroff: 'Power off', halt: 'Halt' };

const told = (output: string): PowerRequest => ({ kind: 'told', output, stderr: '', exitCode: 0 });
const refused = (stderr: string): PowerRequest => ({ kind: 'told', output: '', stderr, exitCode: 1 });

const haltHelp = (name: string, action: PowerAction): string => [
  `${name} [OPTIONS...]${action === 'reboot' ? ' [ARG]' : ''}`,
  '',
  `${HALT_WORDS[action]} the system.`,
  '',
  'Options:',
  '     --help      Show this help',
  '     --halt      Halt the machine',
  '  -p --poweroff  Switch off the machine',
  '     --reboot    Reboot the machine',
  '  -f --force     Force immediate halt/power-off/reboot',
  "  -w --wtmp-only Don't halt/power-off/reboot, just write wtmp record",
  "  -d --no-wtmp   Don't write wtmp record",
  "     --no-wall   Don't send wall message before halt/power-off/reboot",
  '',
  'See the halt(8) man page for details.',
].join('\n');

const SHUTDOWN_HELP = [
  'shutdown [OPTIONS...] [TIME] [WALL...]',
  '',
  'Shut down the system.',
  '',
  'Options:',
  '     --help      Show this help',
  '  -H --halt      Halt the machine',
  '  -P --poweroff  Power-off the machine',
  '  -r --reboot    Reboot the machine',
  '  -h             Equivalent to --poweroff, overridden by --halt',
  "  -k             Don't halt/power-off/reboot, just send warnings",
  "     --no-wall   Don't send wall message before halt/power-off/reboot",
  '  -c             Cancel a pending shutdown',
  '',
  'See the shutdown(8) man page for details.',
].join('\n');

function haltRequest(name: PowerAction, args: readonly string[]): PowerRequest {
  let action = name;
  let onlyRecords = false;
  for (const word of args) {
    if (word === '--help') return told(haltHelp(name, action));
    if (word === '--halt') action = 'halt';
    else if (word === '--reboot') action = 'reboot';
    else if (word === '--poweroff') action = 'poweroff';
    else if (word === '--wtmp-only') onlyRecords = true;
    else if (['--force', '--no-wtmp', '--no-sync', '--no-wall'].includes(word)) continue;
    else if (word.startsWith('--')) return refused(`${name}: unrecognized option '${word}'`);
    else if (word.startsWith('-')) {
      for (const letter of word.slice(1)) {
        if (!HALT_OPTIONS.includes(letter)) return refused(`${name}: invalid option -- '${letter}'`);
        if (letter === 'p') action = 'poweroff';
        if (letter === 'w') onlyRecords = true;
      }
    }
  }
  return onlyRecords ? told('') : { kind: 'now', action };
}

function timeOf(text: string, nowMs: number, startOfDayMs: number): number | null {
  if (text === 'now') return 0;
  if (!text.includes(':')) return /^\+?\d+$/.test(text) ? nowMs + Number(text) * MINUTE_MS : null;
  const clock = /^(\d+):(\d+)$/.exec(text);
  if (clock === null || Number(clock[1]) > 23 || Number(clock[2]) > 59) return null;
  const today = startOfDayMs + (Number(clock[1]) * 60 + Number(clock[2])) * MINUTE_MS;
  return today > nowMs ? today : today + DAY_MS;
}

function shutdownRequest(args: readonly string[], nowMs: number, startOfDayMs: number): PowerRequest {
  let action: PowerAction = 'poweroff';
  let cancel = false;
  let dryRun = false;
  const operands: string[] = [];
  const letters: Readonly<Record<string, () => void>> = {
    H: () => { action = 'halt'; },
    P: () => { action = 'poweroff'; },
    r: () => { action = 'reboot'; },
    h: () => { action = action === 'halt' ? 'halt' : 'poweroff'; },
    k: () => { dryRun = true; },
    c: () => { cancel = true; },
    a: () => undefined, f: () => undefined, F: () => undefined, t: () => undefined,
  };
  const words: Readonly<Record<string, string>> = { '--halt': 'H', '--poweroff': 'P', '--reboot': 'r' };
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word === '--help') return told(SHUTDOWN_HELP);
    if (word === '--no-wall') continue;
    if (word.startsWith('--')) {
      if (!(word in words)) return refused(`shutdown: unrecognized option '${word}'`);
      letters[words[word]]();
    } else if (word.startsWith('-') && word.length > 1) {
      for (const letter of word.slice(1)) {
        if (!(letter in letters)) return refused(`shutdown: invalid option -- '${letter}'`);
        letters[letter]();
      }
      if (word.endsWith('t')) index++;
    } else operands.push(word);
  }
  if (cancel) return { kind: 'cancel' };
  const atMs = operands.length === 0 ? nowMs + MINUTE_MS : timeOf(operands[0], nowMs, startOfDayMs);
  if (atMs === null) return refused(`Failed to parse time specification: ${operands[0]}`);
  return atMs === 0 && !dryRun ? { kind: 'now', action } : { kind: 'later', action, atMs: atMs === 0 ? nowMs : atMs, dryRun };
}

export function powerRequest(command: string, args: readonly string[], nowMs: number, startOfDayMs: number): PowerRequest {
  return command === 'shutdown' ? shutdownRequest(args, nowMs, startOfDayMs) : haltRequest(command as PowerAction, args);
}

export const scheduledNotice = (action: PowerAction, atMs: number, zone: string): string =>
  `${action === 'reboot' ? 'Reboot' : 'Shutdown'} scheduled for ${formatTimestamp(atMs * 1000, 'pretty', systemdClock(zone))}, use 'shutdown -c' to cancel.`;

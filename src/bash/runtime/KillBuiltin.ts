import { legalNumber } from './ExitStatus';
import { builtinUsage } from './HelpBuiltin';
import { signalName } from './Signals';

const TRAP_ONLY_SIGNALS: ReadonlySet<string> = new Set(['ERR', 'DEBUG', 'RETURN']);

export type KillRequest =
  | { readonly kind: 'usage' }
  | { readonly kind: 'refused'; readonly message: string }
  | { readonly kind: 'listing'; readonly specifications: readonly string[] }
  | { readonly kind: 'signal'; readonly signal: string | null; readonly targets: readonly string[] };

function decodedSignal(specification: string): string | null {
  const name = signalName(specification);
  return name === null || TRAP_ONLY_SIGNALS.has(name) ? null : name;
}

export function killUsage(): string {
  return `kill: usage: ${builtinUsage('kill')}\n`;
}

export function parseKill(args: readonly string[]): KillRequest {
  let specification: string | null = null;
  let listing = false;
  let index = 0;
  for (; index < args.length; index++) {
    const word = args[index];
    if (word === '-l' || word === '-L') listing = true;
    else if (word === '-s' || word === '-n') {
      index++;
      if (args[index] === undefined) return { kind: 'refused', message: `kill: ${word}: option requires an argument` };
      specification = args[index];
    } else if (/^-s[A-Za-z]/.test(word) || /^-n\d/.test(word)) specification = word.slice(2);
    else if (word === '--') {
      index++;
      break;
    } else if (word === '-?') return { kind: 'usage' };
    else if (word.startsWith('-') && specification === null) specification = word.slice(1);
    else break;
  }
  const targets = args.slice(index);
  if (listing) return { kind: 'listing', specifications: targets };
  const signal = specification === null ? 'TERM' : specification === '0' ? null : decodedSignal(specification);
  if (specification !== null && specification !== '0' && signal === null) {
    return { kind: 'refused', message: `kill: ${specification}: invalid signal specification` };
  }
  return targets.length === 0 ? { kind: 'usage' } : { kind: 'signal', signal: signal === 'EXIT' ? null : signal, targets };
}

export type KillTarget =
  | { readonly kind: 'process'; readonly pid: number }
  | { readonly kind: 'job'; readonly specification: string }
  | { readonly kind: 'invalid'; readonly message: string };

export function killTarget(word: string): KillTarget {
  const pid = legalNumber(word);
  if (pid !== null) return { kind: 'process', pid: Number(pid) };
  if (word === '' || word === '-') return { kind: 'invalid', message: `kill: \`${word}': not a pid or valid job spec` };
  if (!word.startsWith('%')) return { kind: 'invalid', message: `kill: ${word}: arguments must be process or job IDs` };
  return { kind: 'job', specification: word };
}

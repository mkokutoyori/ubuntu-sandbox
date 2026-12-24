import { builtinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import type { Environment } from './Environment';
import { builtinUsage } from './HelpBuiltin';
import { signalListing, signalName, signalNumber } from './Signals';

const SHELL_ONLY_CONDITIONS: readonly string[] = ['DEBUG', 'ERR', 'RETURN'];

function listed(signal: string, body: string): string {
  const spoken = signal === 'EXIT' || SHELL_ONLY_CONDITIONS.includes(signal) ? signal : `SIG${signal}`;
  return `trap -- '${body.replace(/'/g, `'\\''`)}' ${spoken}\n`;
}

function position(signal: string): number {
  const condition = SHELL_ONLY_CONDITIONS.indexOf(signal);
  return condition < 0 ? signalNumber(signal) : Number.MAX_SAFE_INTEGER - SHELL_ONLY_CONDITIONS.length + condition;
}

export function runTrap(args: readonly string[], env: Environment): BuiltinResult {
  const { operands, letters } = builtinCall('trap', args);
  if (letters.has('l')) return { output: signalListing(), exitCode: 0 };
  let errors = '';
  const decoded = (word: string): string | null => {
    const name = signalName(word);
    if (name === null) errors += `bash: trap: ${word}: invalid signal specification\n`;
    return name;
  };
  const finished = (output: string): BuiltinResult => ({ output, exitCode: errors === '' ? 0 : 1, ...(errors === '' ? {} : { stderr: errors }) });
  if (letters.has('p') || operands.length === 0) {
    if (operands.length === 0) {
      const all = [...env.listTraps()].sort(([a], [b]) => position(a) - position(b));
      return finished(all.map(([signal, body]) => listed(signal, body)).join(''));
    }
    return finished(operands.map((word) => {
      const name = decoded(word);
      const body = name === null ? undefined : env.getTrap(name);
      return name === null || body === undefined ? '' : listed(name, body);
    }).join(''));
  }
  const [action] = operands;
  const namesSignal = signalName(action) !== null;
  const reverts = (/^\d+$/.test(action) && namesSignal) || (operands.length === 1 && action !== '-' && namesSignal);
  const specifications = reverts ? operands : operands.slice(1);
  if (specifications.length === 0) return { output: '', stderr: `trap: usage: ${builtinUsage('trap')}\n`, exitCode: 2 };
  for (const word of specifications) {
    const name = decoded(word);
    if (name === null) continue;
    if (reverts || action === '-') env.clearTrap(name);
    else env.setTrap(name, action);
  }
  return finished('');
}

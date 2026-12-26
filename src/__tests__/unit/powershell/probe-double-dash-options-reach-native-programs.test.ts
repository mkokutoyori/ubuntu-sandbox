/**
 * Measured: `curl.exe --tls-max 1.1 http://…` reached curl with no argument at
 * all: the parser stopped the command at `--`, which it only read as the
 * decrement operator, and ran `--tls-max …` as a second statement. PowerShell
 * passes such a word as text (tokenizer.cs, tag v7.6.0, ScanGenericToken).
 * `++$x` alone on a line also printed its value, where PowerShell prints nothing.
 * `(…).Property` on two keys without values gave two empty lists instead of
 * nothing: member access enumeration flattens the collections it meets.
 * Before the fix four of the five cases fail; the postfix one is the witness.
 */
import { describe, it, expect } from 'vitest';
import { PSInterpreter } from '@/powershell/interpreter/PSInterpreter';
import { nullProviders } from '@/powershell/providers/NullProviders';
import { NativeCommandNeedsAsync } from '@/powershell/nativeAsync';

const interpreter = (): PSInterpreter => new PSInterpreter(nullProviders());

function nativeLine(code: string): string {
  const shell = interpreter();
  shell.beginInteractive(code);
  try { shell.resumeInteractive(); } catch (step) {
    if (step instanceof NativeCommandNeedsAsync) return step.commandLine;
    throw step;
  }
  return '';
}

describe('a word that starts with two dashes', () => {
  it('is an argument of the program it follows', () => {
    expect(nativeLine('toolbox --tls-max 1.1 --insecure http://10.0.0.9/')).toBe('toolbox --tls-max 1.1 --insecure http://10.0.0.9/');
    expect(nativeLine('toolbox --tls-max=1.1')).toBe('toolbox --tls-max=1.1');
  });

  it('is an argument on the right of an assignment too', () => {
    expect(nativeLine('$r = toolbox --max-time 3 x')).toBe('toolbox --max-time 3 x');
  });

  it('leaves a lone prefix increment silent', () => {
    expect(interpreter().executeInteractive('$x = 5; --$x; $x').trim()).toBe('4');
    expect(interpreter().executeInteractive('$x = 5; (++$x)').trim()).toBe('6');
  });

  it('flattens the collections met by member access enumeration', () => {
    expect(interpreter().executeInteractive('$two = @{ P = @() }, @{ P = @() }; "[" + ($two.P -join ", ") + "]"').trim()).toBe('[]');
    expect(interpreter().executeInteractive('$two = @{ P = 1, 2 }, @{ P = 3 }; ($two.P).Count').trim()).toBe('3');
  });

  it('keeps the postfix operators', () => {
    expect(interpreter().executeInteractive('$x = 5; $x--; $x').trim()).toBe('4');
  });
});

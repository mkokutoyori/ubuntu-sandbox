/**
 * Tests for flow control builtins: exit, return, break, continue.
 */

import { describe, it, expect } from 'vitest';
import { loopDeparture } from '@/bash/runtime/FlowBuiltins';
import { runScriptContent } from '@/bash/runtime/ScriptRunner';
import { BreakSignal, ContinueSignal } from '@/bash/errors/BashError';

const statusOf = (script: string): number => runScriptContent(script, 'bash', [], () => ({ output: '', exitCode: 0 })).exitCode;

describe('exit builtin', () => {
  it.each([
    ['exit', 0], ['exit 42', 42], ['exit abc', 2], ['exit -1', 255], ['false; exit', 1],
  ])('%s ends the shell with %i', (script, status) => {
    expect(statusOf(`${script}\ntrue`)).toBe(status);
  });
});

describe('return builtin', () => {
  it.each([
    ['return', 0], ['return 1', 1], ['return abc', 2], ['false; return', 1],
  ])('%s leaves the function with %i', (body, status) => {
    expect(statusOf(`f() { ${body}; exit 9; }; f`)).toBe(status);
  });
});

describe.each([['break', BreakSignal], ['continue', ContinueSignal]] as const)('%s builtin', (name, signal) => {
  it.each([[[], 1], [['3'], 3], [['9'], 4]] as const)('%j leaves %i of the 4 enclosing loops', (args, levels) => {
    const departure = loopDeparture(name, args, 4);
    expect(departure.signal).toBeInstanceOf(signal);
    expect(departure).toMatchObject({ signal: { levels }, complaint: null });
  });

  it('a word that is not a number ends the shell with 128', () => {
    expect(() => loopDeparture(name, ['abc'], 1)).toThrow(`${name}: abc: numeric argument required`);
    expect(statusOf(`for i in 1; do ${name} abc; done; true`)).toBe(128);
  });

  it.each(['0', '-1'])('%s complains and leaves every loop', (count) => {
    const departure = loopDeparture(name, [count], 4);
    expect(departure.signal).toBeInstanceOf(BreakSignal);
    expect(departure).toMatchObject({ signal: { levels: 4 }, complaint: `bash: ${name}: ${count}: loop count out of range` });
  });
});

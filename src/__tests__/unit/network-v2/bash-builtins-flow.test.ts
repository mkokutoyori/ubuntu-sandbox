/**
 * Tests for flow control builtins: exit, return, break, continue.
 */

import { describe, it, expect } from 'vitest';
import { executeBuiltin } from '@/bash/runtime/Builtins';
import { Environment } from '@/bash/runtime/Environment';
import { runScriptContent } from '@/bash/runtime/ScriptRunner';
import { BreakSignal, ContinueSignal } from '@/bash/errors/BashError';

function run(name: string, args: string[]) {
  const env = new Environment();
  return executeBuiltin(name, args, env, new Map());
}

function catchSignal(name: string, args: string[]): unknown {
  try { run(name, args); return null; } catch (e) { return e; }
}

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

describe('break builtin', () => {
  it('should throw BreakSignal with level 1 by default', () => {
    const e = catchSignal('break', []);
    expect(e).toBeInstanceOf(BreakSignal);
    expect((e as BreakSignal).levels).toBe(1);
  });

  it('should throw BreakSignal with specified levels', () => {
    const e = catchSignal('break', ['3']);
    expect(e).toBeInstanceOf(BreakSignal);
    expect((e as BreakSignal).levels).toBe(3);
  });

  it('should error with non-numeric argument', () => {
    const result = run('break', ['abc']);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('numeric argument required');
  });

  it('should error with 0 or negative', () => {
    const result = run('break', ['0']);
    expect(result.exitCode).toBe(1);
  });
});

describe('continue builtin', () => {
  it('should throw ContinueSignal with level 1 by default', () => {
    const e = catchSignal('continue', []);
    expect(e).toBeInstanceOf(ContinueSignal);
    expect((e as ContinueSignal).levels).toBe(1);
  });

  it('should throw ContinueSignal with specified levels', () => {
    const e = catchSignal('continue', ['2']);
    expect(e).toBeInstanceOf(ContinueSignal);
    expect((e as ContinueSignal).levels).toBe(2);
  });

  it('should error with non-numeric argument', () => {
    const result = run('continue', ['abc']);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('numeric argument required');
  });

  it('should error with 0 or negative', () => {
    const result = run('continue', ['0']);
    expect(result.exitCode).toBe(1);
  });
});

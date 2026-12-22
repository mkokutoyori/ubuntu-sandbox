/**
 * What the Tab key proposes once `complete` has attached a specification to a
 * command. Every expected answer was typed in a real interactive bash 5.2.21
 * (a pty, no startup file); the sources read are pcomplete.c
 * (programmable_completions, gen_compspec_completions, bind_compfunc_variables)
 * and builtins/complete.def.
 *
 * Discrimination: before, `complete` was accepted and forgotten, so Tab listed the
 * files of the directory: 21 of the 23 cases fall. The two cases that pass either way are the WITNESSES
 * `without a specification` and `shopt -u progcomp`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';

const SETUP = [
  'mkdir -p /tmp/w/dir1; touch /tmp/w/file1; cd /tmp/w',
  "complete -W 'alpha beta alpine' foo", 'complete -W one bar', 'complete -o nospace -W one baz',
  '_f() { COMPREPLY=(w${#COMP_WORDS[@]}c${COMP_CWORD}p${COMP_POINT}-$1-$2-$3-t$COMP_TYPE-k$COMP_KEY); }; complete -F _f fn',
  `_g() { compopt -o nospace; COMPREPLY=($(compgen -W 'start stop status' -- "$2")); }; complete -F _g svc`,
  'complete -d dd1; complete -o dirnames -W zz dn; complete -o default -W zz df; complete -W zz nd',
  '_h() { echo NOISE; false; COMPREPLY=(x1 x2); }; complete -F _h noisy; _i() { COMPREPLY=("${COMP_WORDS[@]}"); }; complete -F _i all',
  "complete -F nosuch nf; complete -E -W emptyone; complete -P '<' -S '>' -W in ps",
];

describe('complete decides what Tab proposes', () => {
  let pc: LinuxPC;
  let shell: LinuxShellSession;
  const typed = (line: string): string[] => pc.getCompletionsForSession(line, shell);
  const run = (line: string) => pc.executeCommandInSession(line, shell);

  beforeEach(async () => {
    pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    shell = pc.openShellSession();
    for (const line of SETUP) await run(line);
  });

  it.each([
    ['foo al', ['alpha', 'alpine']], ['foo b', ['beta ']], ['bar ', ['one ']], ['baz ', ['one']],
    ['fn a --x=yy b', ['w6c5p13-fn-b-yy-t9-k9 ']], ['ls; fn aa', ['w2c1p5-fn-aa-fn-t9-k9 ']], ['fn a --x=yy', ['--x=w5c4p11-fn-yy-=-t9-k9 ']],
    ['svc sta', ['start', 'status']], ['svc sto', ['stop']],
    ['dd1 ', ['dir1/']], ['dn ', ['zz ']], ['df f', ['file1 ']], ['nd f', []], ['noisy ', ['x1', 'x2']],
    ['all a=b:c d', [':', '=', 'a', 'all', 'b', 'c', 'd']], ['/x/foo b', ['beta ']], ['nf ', []], ['', ['emptyone ']], ['ps ', ['<in> ']],
  ])('%j proposes %j', (line, expected) => {
    expect(typed(line)).toEqual(expected);
  });

  it('complete -D answers for the commands that have no specification', async () => {
    await run('complete -D -W dflt');
    expect(typed('zork ')).toEqual(['dflt ']);
    expect(typed('foo b')).toEqual(['beta ']);
  });

  it('WITNESS: without a specification Tab lists the files', () => {
    expect(typed('cat f')).toEqual(['file1']);
  });

  it('shopt -u progcomp leaves the specifications aside', async () => {
    await run('shopt -u progcomp');
    expect(typed('foo f')).toEqual(['file1']);
  });

  it('what the function prints reaches the terminal, and $? and the variables of the shell are left alone', async () => {
    await run('false');
    typed('noisy ');
    expect(pc.takeCompletionOutput(shell)).toBe('NOISE');
    typed('nf ');
    expect(pc.takeCompletionOutput(shell)).toBe("bash: completion: function `nosuch' not found");
    expect(await run('echo "$? ${COMP_LINE-unset} ${COMPREPLY-unset}"')).toContain('1 unset unset');
  });
});

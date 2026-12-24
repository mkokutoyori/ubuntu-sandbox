/**
 * What `set -x` prints for the commands that are not a plain word list.
 *
 * Authority: bash 5.2.15 print_cmd.c (xtrace_print_assignment, xtrace_print_word_list, xtrace_print_cond_term,
 * xtrace_print_arith_cmd, the for, select and case heads) and lib/sh/shquote.c; the expected lines were captured on a real
 * bash 5.2.21 and a real dash with these same commands.
 *
 * Measured before: an assignment, `[[ ]]`, `(( ))`, a C-style for, and the head of for, select and case left no trace,
 * and `sh -x` quoted its words, which dash does not.
 *
 * Discriminated against the parent commit: 28 of the 32 cases fall on the parent commit. The four that pass either way: empty words and quotes and
 * the plain command (word lists were already traced), the quoted pattern that still matches, and the loop and case of dash,
 * which print no head there either.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function traced(shell: string, setup: string, line: string): Promise<string> {
  const machine = new LinuxServer('linux-server', 'S1', 0, 0);
  const session = machine.openShellSession({ user: 'root' });
  const run = (text: string) => machine.executeCommandInSession(text, session);
  await run(`cat > /tmp/s <<'STOP'\n${setup}\nset -x\n${line}\nSTOP`);
  return (await run(`${shell} /tmp/s`)).replace(/\n$/, '');
}

describe('bash -x', () => {
  it.each([
    ['assignments', 'x=5 y="a b" z=', "+ x=5\n+ y='a b'\n+ z="],
    ['appended and element assignments', 'x+=" y"; m[1]="a b"', "+ x+=' y'\n+ m[1]='a b'"],
    ['values bash leaves bare', 'x="a=b" v="a%b@c,d" u=a#b', '+ x=a=b\n+ v=a%b@c,d\n+ u=a#b'],
    ['values bash quotes', `y="[a]" z="^" w='a!' t="a:~"`, "+ y='[a]'\n+ z='^'\n+ w='a!'\n+ t='a:~'"],
    ['a list as it is written', 'x=(a* "b*" $y)', '+ x=(a* "b*" $y)'],
    ['a list given to declare', 'declare -a z=(1 2)', "+ z=('1' '2')\n+ declare -a z"],
    ['an associative list', 'declare -A h=([a]=1)', "+ h=(['a']='1')\n+ declare -A h"],
    ['export', 'export A W="x y" B', "+ export A 'W=x y' B\n+ W='x y'"],
    ['readonly', 'readonly R=5', '+ readonly R=5\n+ R=5'],
    ['declare', 'declare q="1 2" r', "+ declare 'q=1 2' r"],
    ['local', 'f() { local a=1 b=$1; }; f "x y"', "+ f 'x y'\n+ local a=1 'b=x y'"],
    ['assignments before a command', 'A=1 B="q r" true', "+ A=1\n+ B='q r'\n+ true"],
    ['a substitution, then its assignment', 'x=$(echo hi)', '++ echo hi\n+ x=hi'],
    ['empty words and quotes', 'true "" "a\'b"', "+ true '' 'a'\\''b'"],
    ['[[ with &&', 'y=6; [[ $y = 6 && -n "a b" ]]', '+ y=6\n+ [[ 6 = 6 ]]\n+ [[ -n a b ]]'],
    ['[[ of one word, of an empty one', '[[ foo ]]; [[ "" = x ]]', "+ [[ -n foo ]]\n+ [[ '' = x ]]"],
    ['[[ negated', '[[ ! -f /x ]]; [[ ! ( b = c ) ]]', '+ [[ ! -f /x ]]\n+ [[ b = c ]]'],
    ['[[ against a quoted pattern', 'b="p*"\n[[ a == "$b"c* ]]; [[ a = $b ]]', "+ b='p*'\n+ [[ a == \\p\\*c* ]]\n+ [[ a = p* ]]"],
    ['[[ against a regular expression', '[[ a =~ "a."c ]]', '+ [[ a =~ a\\.c ]]'],
    ['(( ))', '(( 1 +  2 )); ((k=1+1))', '+ ((  1 +  2  ))\n+ (( k=1+1 ))'],
    ['for (( ))', 'for ((k=0;k<1;k++)); do :; done', '+ (( k=0 ))\n+ (( k<1 ))\n+ :\n+ (( k++ ))\n+ (( k<1 ))'],
    ['for ((;;))', 'for ((;;)); do break; done', '+ (( 1 ))\n+ (( 1 ))\n+ break'],
    ['for', 'for x in "a b" c; do :; done', '+ for x in "a b" c\n+ :\n+ for x in "a b" c\n+ :'],
    ['for without a list', 'f() { for q; do :; done; }; f a', '+ f a\n+ for q in "$@"\n+ :'],
    ['case', 'case $(echo k) in *) :;; esac', '+ case $(echo k) in\n++ echo k\n+ :'],
    ['assignments, then the command, then its redirection that fails', 'A=1 true > /nonexist/x', '+ A=1\n+ true\n/tmp/s: line 3: /nonexist/x: No such file or directory'],
    ['a redirection does not see the assignment of its command', 'A=/tmp/f echo hi > "$A"', '+ A=/tmp/f\n+ echo hi\n/tmp/s: line 3: : No such file or directory'],
    ['witness: a plain command', 'true a', '+ true a'],
  ])('%s', async (_what, line, expected) => {
    expect(await traced('bash', '', line)).toBe(expected);
  });

  it('matches a quoted pattern as before while it is traced', async () => {
    expect(await traced('bash', 'b="p*"', '[[ "p*c" == "$b"c && pxc != "$b"c ]] && true ok')).toContain('+ true ok');
  });
});

describe('sh -x', () => {
  it.each([
    ['assignments on one line, not quoted', 'x=5 y="a b"', '+ x=5 y=a b'],
    ['assignments and their command', 'A=1 B="q r" true', '+ A=1 B=q r true'],
    ['words not quoted', 'true "a b" ""', '+ true a b '],
    ['export', 'export V="1 2"', '+ export V=1 2'],
    ['no head for a loop or a case', 'for i in 1; do :; done; case a in a) :;; esac', '+ :\n+ :'],
  ])('%s', async (_what, line, expected) => {
    expect(await traced('sh', '', line)).toBe(expected);
  });
});

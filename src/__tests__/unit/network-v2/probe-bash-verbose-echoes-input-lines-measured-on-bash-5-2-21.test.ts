/*
 * bash's verbose option (-v, --verbose, set -v, set -o verbose), ported from bash 5.2.21 (the Ubuntu noble orig
 * tarball, sha256 ec21ab4e…): shell_getc in parse.y echoes each input line to stderr as the parser reads it, eval,
 * source and trap strings go through the same reader, command and process substitution turn the flag off
 * (subst.c, change_flag ('v', FLAG_OFF)), and `set -` turns off -x and -v and keeps the positional parameters when
 * no argument follows (set.def). Measured on the real bash 5.2.21 and dash 0.5.12 of the dev container (scratchpad
 * gen47, gen45/real.py, run from /tmp/ff with 2>&1 and the status in brackets): a line is echoed once, before the
 * commands read with it run, a compound command or a here-document is echoed whole before it runs, comments and blank
 * lines are echoed with the command that follows them or at the end of the input, and dash echoes what it reads from
 * a file or stdin but never a -c or eval string. Before, the option was stored and nothing was echoed.
 *
 * Measured against the commit before (git stash on src/bash): 40 of 46 cases fall. Six pass either way: `sh -v -c` and
 * `dash -c 'set -v ...'` are the witnesses that dash never echoes a -c string, `shopt -o verbose` read the stored option
 * already, and `set - c`, `set +` and `set + c` assigned or kept what they had to before.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

type Sh = { executeCommand(line: string): Promise<string> };

const normalise = (text: string): string => text.replace(/line 1: /g, '').replace(/[\u2018\u2019]/g, "'").replace(/\n+$/, '');

async function lab(): Promise<Sh> {
  const machine = new LinuxPC('linux-pc', 'PC1', 0, 0) as unknown as Sh & { powerOn(): void };
  machine.powerOn();
  await machine.executeCommand('rm -rf /tmp/ff; mkdir -p /tmp/ff; cd /tmp/ff');
  return machine;
}

const CASES: ReadonlyArray<readonly [string, string]> = [
  ["bash -v -c 'echo a; echo b'", "echo a; echo b\na\nb\n[0]"],
  ["bash -v -c 'echo a\necho b'", "echo a\na\necho b\nb\n[0]"],
  ["bash --verbose -c 'echo a'", "echo a\na\n[0]"],
  ["bash -c 'set -v\necho a\n# comment\n\necho b'", "echo a\na\n# comment\n\necho b\nb\n[0]"],
  ["bash -c 'set -v; echo same\necho next'", "same\necho next\nnext\n[0]"],
  ["bash -c 'set -v\nset +v\necho hidden'", "set +v\nhidden\n[0]"],
  ["bash -c 'set -o verbose\nif true; then\n  echo in\nfi; echo after'", "if true; then\n  echo in\nfi; echo after\nin\nafter\n[0]"],
  ["bash -c 'set -v\ncat <<EOF\nh1\nEOF\necho end'", "cat <<EOF\nh1\nEOF\nh1\necho end\nend\n[0]"],
  ["bash -c 'set -v\neval \"echo e1; echo e2\"'", "eval \"echo e1; echo e2\"\necho e1; echo e2\ne1\ne2\n[0]"],
  ["printf 'echo s1\\n# c\\necho s2\\n' > src.sh; bash -c 'set -v\n. ./src.sh'", ". ./src.sh\necho s1\ns1\n# c\necho s2\ns2\n[0]"],
  ["bash -c 'set -v\nf() { echo inf; }\nf\nx=$(echo sub); echo $x'", "f() { echo inf; }\nf\ninf\nx=$(echo sub); echo $x\nsub\n[0]"],
  ["bash -c 'set -v\necho y\nset -\necho z'", "echo y\ny\nset -\nz\n[0]"],
  ["printf 'echo a\\n\\n# c\\n' | bash -v", "echo a\na\n\n# c\n[0]"],
  ["printf 'set -v\\necho a\\n# t\\n' > v.sh; bash v.sh", "echo a\na\n# t\n[0]"],
  ["printf 'echo a\\n' > v2.sh; bash -v v2.sh", "echo a\na\n[0]"],
  ["bash -c 'set -v\necho $-'", "echo $-\nhvBc\n[0]"],
  ["bash -c 'set -v\necho a' 2>/dev/null", "echo a\na\n[0]"],
  ["bash -c 'set -v\nfor i in 1 2; do\n  echo $i\ndone'", "for i in 1 2; do\n  echo $i\ndone\n1\n2\n[0]"],
  ["bash -c 'set -v\necho a \\\n  b'", "echo a \\\n  b\na b\n[0]"],
  ["bash -c 'set -v\n(echo sub)'", "(echo sub)\nsub\n[0]"],
  ["bash -c 'set -v\necho a\nif'", "echo a\na\nif\nbash: -c: line 4: syntax error: unexpected end of file\n[2]"],
  ["bash -xv -c 'echo a'", "echo a\n+ echo a\na\n[0]"],
  ["bash -c 'set -v\necho a # trailing\n'", "echo a # trailing\na\n[0]"],
  ["bash -c 'set -v\nwhile false; do :; done\necho w'", "while false; do :; done\necho w\nw\n[0]"],
  ["bash -c 'set -v\necho $(echo in)\necho `echo bq`'", "echo $(echo in)\nin\necho `echo bq`\nbq\n[0]"],
  ["bash -c 'set -v\nsource /dev/null\necho n'", "source /dev/null\necho n\nn\n[0]"],
  ["bash -c 'set -v\ncase x in\n  x) echo cx;;\nesac'", "case x in\n  x) echo cx;;\nesac\ncx\n[0]"],
  ["bash -c 'set -v\necho one; set +v; echo two\necho three'", "echo one; set +v; echo two\none\ntwo\nthree\n[0]"],
  ["sh -v -c 'echo a'", "a\n[0]"],
  ["dash -c 'set -v\necho a\n# c\necho b'", "a\nb\n[0]"],
  ["printf 'echo a\\n# c\\n' | dash -v", "echo a\na\n# c\n[0]"],
  ["bash -c 'shopt -o verbose; set -v; shopt -o verbose'", "verbose        \toff\nverbose        \ton\n[0]"],
  ["bash -c 'set -v\ntrap \"echo t1; echo t2\" EXIT\necho a'", "trap \"echo t1; echo t2\" EXIT\necho a\na\necho t1; echo t2\nt1\nt2\n[0]"],
  ["bash -c 'set -v\neval \"echo e1\necho e2\"'", "eval \"echo e1\necho e2\"\necho e1\ne1\necho e2\ne2\n[0]"],
  ["bash -c 'set -v\nf() { eval \"echo fe\"; }\nf'", "f() { eval \"echo fe\"; }\nf\necho fe\nfe\n[0]"],
  ["bash -c 'set -v\nx=$(eval \"echo inner\")\necho $x'", "x=$(eval \"echo inner\")\necho $x\ninner\n[0]"],
  ["bash -c 'set -v\necho $(echo $-)'", "echo $(echo $-)\nhBc\n[0]"],
  ["bash -c 'set -v\ncat <(echo ps)'", "cat <(echo ps)\nps\n[0]"],
  ["printf 'set -v\\necho a\\n. ./src.sh\\neval \"echo e1\\necho e2\"\\n' > d.sh; printf 'echo s1\\n# c\\n' > src.sh; dash d.sh", "echo a\na\n. ./src.sh\necho s1\ns1\n# c\neval \"echo e1\necho e2\"\ne1\ne2\n[0]"],
  ["bash -c 'set -- a b; set -; echo $#'", "2\n[0]"],
  ["bash -c 'set -- a b; set - c; echo $# $1'", "1 c\n[0]"],
  ["bash -c 'set -x; set -; echo $-'", "+ set -\nhBc\n[0]"],
  ["bash -c 'set -x; set +; echo $-'", "+ set +\n+ echo hxBc\nhxBc\n[0]"],
  ["bash -c 'set -- a b; set +; echo $#'", "2\n[0]"],
  ["bash -c 'set -x; set - -e; echo $- $1'", "+ set - -e\nhBc -e\n[0]"],
  ["bash -c 'set -- a b; set + c; echo $# $1'", "1 c\n[0]"],
];

describe('bash verbose input echo against the real bash 5.2.21 and dash 0.5.12', () => {
  it.each(CASES)('%s', async (line, expected) => {
    const machine = await lab();
    const answer = await machine.executeCommand(`cd /tmp/ff; ${line} 2>&1; echo "[$?]"`);
    expect(normalise(answer)).toBe(expected);
  });
});

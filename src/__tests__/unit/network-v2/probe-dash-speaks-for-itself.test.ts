/*
 * A script run by dash (`sh file`, `sh -c`, or `#!/bin/sh` run by its path) reported its errors in bash's words,
 * accepted the bash-only builtins, `[[`, arrays and `set -o pipefail`, and every line number of a script that starts
 * with a `#!` line was one too small, in bash as in dash. DashBuiltins.ts carries dash's words. The Debian build of dash
 * leaves LINENO empty (`dash -c 'echo "L$LINENO"'` prints `L`).
 *
 * Every row was produced by the real dash 0.5.12 of the dev container, `dash -c LINE x.sh`; jammy's 0.5.11 prints
 * the same texts. A builtin error that ends a dash script (`cd` excepted) is not modelled beyond the status shown.
 *
 * Measured against the commit before (e986026e2, in a worktree): 31 of the 33 cases fall.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

const CASES: ReadonlyArray<readonly [string, string, number]> = [
  ["nope", "x.sh: 1: nope: not found\n", 127],
  ["./nope", "x.sh: 1: ./nope: not found\n", 127],
  ["/etc/passwd", "x.sh: 1: /etc/passwd: Permission denied\n", 126],
  ["/etc", "x.sh: 1: /etc: Permission denied\n", 126],
  ["cat < /nope", "x.sh: 1: cannot open /nope: No such file\n", 2],
  ["echo a > /nope/x", "x.sh: 1: cannot create /nope/x: Directory nonexistent\n", 2],
  ["echo a > /etc", "x.sh: 1: cannot create /etc: Is a directory\n", 2],
  ["set -u; echo $x", "x.sh: 1: x: parameter not set\n", 2],
  ["cd /nope", "x.sh: 1: cd: can't cd to /nope\n", 2],
  ["readonly a=1; a=2", "x.sh: 1: a: is read only\n", 2],
  ["export 1a=2", "x.sh: 1: export: 1a: bad variable name\n", 2],
  ["exit abc", "x.sh: 1: exit: Illegal number: abc\n", 2],
  ["echo ${x?bad}", "x.sh: 1: x: bad\n", 2],
  ["echo ${x:?}", "x.sh: 1: x: parameter not set or null\n", 2],
  ["[[ a = a ]] && echo y", "x.sh: 1: [[: not found\n", 127],
  ["let a=1", "x.sh: 1: let: not found\n", 127],
  ["source /etc/hostname", "x.sh: 1: source: not found\n", 127],
  ["shopt -s nullglob", "x.sh: 1: shopt: not found\n", 127],
  ["declare a=1", "x.sh: 1: declare: not found\n", 127],
  ["a=(1 2)", "x.sh: 1: Syntax error: \"(\" unexpected\n", 2],
  ["set -C; echo a > /etc/hostname", "x.sh: 1: cannot create /etc/hostname: File exists\n", 2],
  ["command nope", "x.sh: 1: nope: not found\n", 127],
  ["exec nope", "x.sh: 1: exec: nope: not found\n", 127],
  ["test 1 -eq a", "x.sh: 1: test: Illegal number: a\n", 2],
  ["local a", "x.sh: 1: local: not in a function\n", 2],
  ["set -o pipefail; echo a", "x.sh: 1: set: Illegal option -o pipefail\n", 2],
  ["set -Z", "x.sh: 1: set: Illegal option -Z\n", 2],
  ["set -eu; echo ok", "ok\n", 0],
  ["echo one; nope; echo two", "one\nx.sh: 1: nope: not found\ntwo\n", 0],
];

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await server.executeCommand('sudo -i');
  await server.executeCommand('cd /tmp');
});

const script = async (path: string, text: string): Promise<void> => {
  await server.executeCommand(`cat > ${path} <<'FIN'\n${text}\nFIN\nchmod +x ${path}`);
};

describe('dash speaks for itself', () => {
  it.each(CASES)('%s', async (line, expected, status) => {
    await script('/tmp/line', line);
    const answer = await server.executeCommand('dash -c "$(cat /tmp/line)" x.sh < /dev/null 2>&1; echo "[$?]"');
    expect(answer.trimEnd()).toBe(`${expected}[${status}]`);
  });
});

describe('a script run by its path', () => {
  it('with #!/bin/sh speaks like dash, with the line of the file', async () => {
    await script('/tmp/d.sh', '#!/bin/sh\nnope\n[[ a = a ]]\necho $LINENO');
    expect((await server.executeCommand('/tmp/d.sh')).trimEnd()).toBe('/tmp/d.sh: 2: nope: not found\n/tmp/d.sh: 3: [[: not found');
  });
  it('with #!/bin/bash speaks like bash, with the line of the file', async () => {
    await script('/tmp/b.sh', '#!/bin/bash\nnope\n[[ a = a ]] && echo $LINENO');
    expect((await server.executeCommand('/tmp/b.sh')).trimEnd()).toBe('/tmp/b.sh: line 2: nope: command not found\n3');
  });
  it('shows its interpreter in ps', async () => {
    await script('/tmp/p.sh', '#!/bin/sh\nps -o args= -p $$');
    expect((await server.executeCommand('/tmp/p.sh')).trimEnd()).toBe('/bin/sh /tmp/p.sh');
  });
  it('witness: the same words under bash keep the words of bash', async () => {
    expect((await server.executeCommand("bash -c 'let a=1+1; [[ $a = 2 ]] && echo $a; set -o pipefail; nope' 2>&1")).trimEnd()).toMatch(/^2\n.*nope: command not found$/);
  });
});

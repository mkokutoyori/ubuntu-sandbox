/*
 * bash -r was accepted and ignored, set -r refused, $- never expanded outside double quotes, the options of the
 * interactive shell leaked into every bash -c, and a readonly variable aborted the whole line under local, declare,
 * export and a prefix assignment. Every expected string below was produced by the real bash 5.2.21 of the dev container
 * (scratchpad gen45/real.py, run from /tmp/ff with 2>&1 and the status in brackets); the 'line 1: ' prefix of bash -c
 * is dropped on both sides.
 *
 * Measured against the commit before (git stash on src): 45 of the 49 cases fall. The 4 that pass either way are
 * witnesses built in the same lab, proving it can tell an allowed form from a refused one: the redirections a restricted
 * shell keeps (>&2 and 2>&1, < feeding a pipe, exec 3<&0) and popd, which bash does not restrict.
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
  ["bash -c 'echo $-'", "hBc\n[0]"],
  ["bash -c 'echo \"$-\" ${-}'", "hBc hBc\n[0]"],
  ["echo 'echo $-' | bash", "hBs\n[0]"],
  ["printf 'echo $-\\n' > dm.sh; bash dm.sh", "hB\n[0]"],
  ["bash -c 'set -ex; echo $-'", "+ echo ehxBc\nehxBc\n[0]"],
  ["set -o noglob; bash -c 'echo $SHELLOPTS'; set +o noglob", "braceexpand:hashall:interactive-comments\n[0]"],
  ["printf 'readonly X=1\\nX=2; echo same-line\\necho after\\nf(){\\n  local X=2\\n  echo in\\n}\\nf\\nexport X=3; echo e=$?\\ndeclare X=4; echo d=$?\\nX=5 true; echo t=$?\\nX+=6; echo p=$?\\necho end\\n' > ro.sh; bash ro.sh", "ro.sh: line 2: X: readonly variable\nafter\nro.sh: line 5: local: X: readonly variable\nin\nro.sh: line 9: X: readonly variable\ne=1\nro.sh: line 10: declare: X: readonly variable\nd=1\nro.sh: line 11: X: readonly variable\nt=0\nro.sh: line 12: X: readonly variable\nend\n[0]"],
  ["bash -c 'readonly X=1; declare X=4 Y=5; echo \"d=$? Y=$Y\"; export X=3 Z=1; echo \"e=$? Z=$Z\"; X=5 W=6 bash -c \"echo W=\\$W\"; echo \"t=$?\"; readonly X=9; echo \"r=$?\"; typeset X=1; echo \"ty=$?\"'", "bash: declare: X: readonly variable\nd=1 Y=5\nbash: X: readonly variable\ne=1 Z=1\nbash: X: readonly variable\nW=6\nt=0\nbash: X: readonly variable\nr=1\nbash: typeset: X: readonly variable\nty=1\n[0]"],
  ["bash -r -c 'echo $-'", "hrBc\n[0]"],
  ["bash -r -c 'set -ex; echo $-'", "+ echo ehrxBc\nehrxBc\n[0]"],
  ["bash -r -c 'cd /tmp'", "bash: cd: restricted\n[1]"],
  ["bash -r -c 'echo a; cd /; echo b'", "a\nbash: cd: restricted\nb\n[0]"],
  ["bash -r -c 'pushd /tmp'", "bash: pushd: restricted\n[1]"],
  ["bash -r -c 'builtin cd /; command cd /'", "bash: cd: restricted\nbash: cd: restricted\n[1]"],
  ["bash -r -c '( cd / ); echo after'", "bash: cd: restricted\nafter\n[0]"],
  ["bash -r -c 'PATH=/x; echo after'", "bash: PATH: readonly variable\n[1]"],
  ["bash -r -c 'unset SHELL; echo $?'", "bash: unset: SHELL: cannot unset: readonly variable\n1\n[0]"],
  ["bash -r -c 'export ENV=/x; echo $?'", "bash: ENV: readonly variable\n1\n[0]"],
  ["bash -r -c 'declare HISTFILE=x; echo $?'", "bash: declare: HISTFILE: readonly variable\n1\n[0]"],
  ["bash -r -c 'BASH_ENV=/x true; echo $?'", "bash: BASH_ENV: readonly variable\n0\n[0]"],
  ["bash -r -c '/bin/ls /; echo $?'", "bash: /bin/ls: restricted: cannot specify `/' in command names\n1\n[0]"],
  ["bash -r -c './x; echo $?'", "bash: ./x: restricted: cannot specify `/' in command names\n1\n[0]"],
  ["bash -r -c '. /etc/hostname'", "bash: .: /etc/hostname: restricted\n[1]"],
  ["bash -r -c 'source sub/x'", "bash: source: sub/x: restricted\n[1]"],
  ["bash -r -c 'echo hi > rout; echo rc=$?' 2>&1; [ -e rout ] && echo exists || echo absent", "bash: rout: restricted: cannot redirect output\nrc=1\nabsent\n[0]"],
  ["bash -r -c 'echo hi >> rout'", "bash: rout: restricted: cannot redirect output\n[1]"],
  ["bash -r -c 'echo hi &> rout'", "bash: rout: restricted: cannot redirect output\n[1]"],
  ["bash -r -c 'echo hi >| rout'", "bash: rout: restricted: cannot redirect output\n[1]"],
  ["bash -r -c 'echo x >&rout'", "bash: rout: restricted: cannot redirect output\n[1]"],
  ["bash -r -c 'echo hi 2>/dev/null; echo ok'", "bash: /dev/null: restricted: cannot redirect output\nok\n[0]"],
  ["bash -r -c 'echo hi >&2; echo hi 2>&1; echo ok'", "hi\nhi\nok\n[0]"],
  ["bash -r -c 'cat < /etc/hostname | wc -l'", "1\n[0]"],
  ["bash -r -c 'exec ls; echo after'", "bash: exec: restricted\nafter\n[0]"],
  ["bash -r -c 'exec 3>rout'", "bash: rout: restricted: cannot redirect output\n[1]"],
  ["bash -r -c 'exec 3<&0; echo rc=$?'", "rc=0\n[0]"],
  ["bash -r -c 'command -p ls'", "bash: command: -p: restricted\n[1]"],
  ["bash -r -c 'command -pv ls'", "bash: command: -p: restricted\n[1]"],
  ["bash -r -c 'hash -p /bin/ls ls'", "bash: hash: /bin/ls: restricted\n[1]"],
  ["bash -r -c 'enable -n echo; echo $?; enable echo; echo $?'", "0\nbash: enable: restricted\n1\n[0]"],
  ["bash -r -c 'enable -f x y'", "bash: enable: restricted\n[1]"],
  ["bash -r -c 'set +r'", "bash: set: +r: invalid option\nset: usage: set [-abefhkmnptuvxBCEHPT] [-o option-name] [--] [-] [arg ...]\n[1]"],
  ["bash -c 'set +r; echo $?'", "0\n[0]"],
  ["bash -c 'set -r; echo $-; cd /tmp'", "hrBc\nbash: cd: restricted\n[1]"],
  ["bash -r -c 'shopt restricted_shell; shopt -u restricted_shell; shopt restricted_shell'", "restricted_shell\ton\nrestricted_shell\ton\n[0]"],
  ["bash -c 'set -r; shopt restricted_shell'", "restricted_shell\toff\n[1]"],
  ["bash -c 'shopt -s restricted_shell; echo $?; shopt restricted_shell'", "0\nrestricted_shell\toff\n[1]"],
  ["bash -r -c 'readonly -p' | grep -E '^declare -r (BASH_ENV|ENV|HISTFILE)$'", "declare -r BASH_ENV\ndeclare -r ENV\ndeclare -r HISTFILE\n[0]"],
  ["bash -r -c 'popd'", "bash: popd: directory stack empty\n[1]"],
  ["printf 'echo $-\\ncd /\\n' > rs.sh; bash -r rs.sh", "hrB\nrs.sh: line 2: cd: restricted\n[1]"],
];

describe('bash restricted mode, readonly and $- against the real bash 5.2.21', () => {
  it.each(CASES)('%s', async (line, expected) => {
    const machine = await lab();
    const answer = await machine.executeCommand(`cd /tmp/ff; ${line} 2>&1; echo "[$?]"`);
    expect(normalise(answer)).toBe(expected);
  });
});

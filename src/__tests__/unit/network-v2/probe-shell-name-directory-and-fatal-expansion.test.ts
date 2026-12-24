/**
 * A shell answers under the name it was started by, hands its directory on, and a fatal expansion ends only the shell that meets it.
 *
 * Authority: every expected text was recorded from bash 5.2.21 and dash 0.5.12, run without privileges in a directory that holds `d` (a
 * directory), `f` (`a b`, `c`) and `no` (mode 0); var.c, cd.c, exec.c and input.c of dash 0.5.12, error.c and shell.c of bash 5.2.
 *
 * Measured before: `sh -c env` showed no PWD; `/bin/sh -c nosuch` answered `sh: 1:`; `sh nofile` answered with the words and the status of
 * bash; `(echo ${x?no}); echo $?` ended the parent shell, as did the same expansion in a pipeline or in the background; `bash -c` left with
 * 1 instead of 127; a message of a sourced file or of a function of `-c` named the caller; `env` took the input meant for the next command;
 * `sh -c 'setfacl …'` answered `not found` because sixteen commands the machine answers had no file.
 *
 * Discriminated against the parent commit: 102 of 161 cases fall. The others are lines on which nothing changed (a plain `cat`, a
 * script that exists, a refusal bash words the same way) and serve as witnesses.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let run: (line: string) => Promise<string>;

beforeAll(async () => {
  const machine = new LinuxServer('linux-server', 'P', 0, 0);
  const root = machine.openShellSession({ user: 'root' });
  await machine.executeCommandInSession('useradd -m zed', root);
  const user = machine.openShellSession({ user: 'zed' });
  run = async (line) => {
    await machine.executeCommandInSession('rm -rf /tmp/w; mkdir -p /tmp/w/d; printf "a b\\nc\\n" > /tmp/w/f; echo x > /tmp/w/no; chmod 0 /tmp/w/no; chmod 777 /tmp/w; chmod 666 /tmp/w/f', root);
    await machine.executeCommandInSession(`cd /tmp/w; cat > /tmp/s <<'STOP'\n${line}\necho "rc=$?"\nSTOP`, user);
    const answer = await machine.executeCommandInSession(
      'env -i PATH=/usr/bin:/bin HOME=/root LANG=C.UTF-8 bash -c "$(cat /tmp/s)" </dev/null', user,
    );
    return `${answer.replace(/\n$/, '')}\n`;
  };
});

describe("the environment a shell passes on", () => {
  it.each([
    ["env -i sh -c env", "PWD=/tmp/w\nrc=0\n"],
    ["env -i A=1 sh -c 'env; true'", "A=1\nPWD=/tmp/w\nrc=0\n"],
    ["env -i sh -c 'echo $_; env'", "\nPWD=/tmp/w\nrc=0\n"],
    ["env -i sh -c 'export B=2; env'", "B=2\nPWD=/tmp/w\nrc=0\n"],
    ["env -i sh -c 'cd /; env'", "OLDPWD=/tmp/w\nPWD=/\nrc=0\n"],
    ["env -i sh -c 'cd /; cd -; env'", "/tmp/w\nOLDPWD=/\nPWD=/tmp/w\nrc=0\n"],
    ["sh -c 'echo $_'", "/usr/bin/sh\nrc=0\n"],
    ["sh -c 'true a b; echo $_'", "/usr/bin/sh\nrc=0\n"],
    ["env -i bash -c 'env; true'", "PWD=/tmp/w\nSHLVL=1\n_=/usr/bin/env\nrc=0\n"],
    ["env -i bash -c 'cd /; env | sort'", "OLDPWD=/tmp/w\nPWD=/\nSHLVL=1\n_=/usr/bin/env\nrc=0\n"],
    ["env -i sh -c 'cd /; export -p'", "export OLDPWD='/tmp/w'\nexport PWD='/'\nrc=0\n"],
    ["env -i LOGNAME=a HOME=/h PATH=/usr/bin:/bin LANG=C.UTF-8 SHELL=/bin/sh sh -c 'export ZED=1 AB=2; env'", "AB=2\nHOME=/h\nLOGNAME=a\nPATH=/usr/bin:/bin\nLANG=C.UTF-8\nSHELL=/bin/sh\nZED=1\nPWD=/tmp/w\nrc=0\n"],
    ["env -i A=1 sh -c 'A=3 B=4 env'", "A=3\nB=4\nPWD=/tmp/w\nrc=0\n"],
    ["env -i MAIL=x TERM=vt100 PATH=/usr/bin:/bin AIML=2 sh -c 'env'", "MAIL=x\nAIML=2\nTERM=vt100\nPATH=/usr/bin:/bin\nPWD=/tmp/w\nrc=0\n"],
  ])('%s', async (line, recorded) => {
    expect(await run(line)).toBe(recorded);
  });
});

describe("a fatal expansion ends only the shell that meets it", () => {
  it.each([
    ["bash -c 'echo ${x?no}; echo b'", "bash: line 1: x: no\nrc=127\n"],
    ["echo 'echo ${x?no}; echo b' > f; bash f", "f: line 1: x: no\nrc=1\n"],
    ["echo 'echo ${x:?}; echo b' > f; bash f", "f: line 1: x: parameter null or not set\nrc=1\n"],
    ["bash -c '(echo ${x?no}); echo $?'", "bash: line 1: x: no\n1\nrc=0\n"],
    ["bash -c 'y=$(echo ${x?no}); echo $?'", "bash: line 1: x: no\n1\nrc=0\n"],
    ["bash -c 'set -u; echo $x; echo b'", "bash: line 1: x: unbound variable\nrc=127\n"],
    ["echo 'set -u; echo $x; echo b' > f; bash f", "f: line 1: x: unbound variable\nrc=1\n"],
    ["bash -c '(set -u; echo $x); echo $?'", "bash: line 1: x: unbound variable\n1\nrc=0\n"],
    ["bash -c 'set -u; y=$(echo $x); echo $?'", "bash: line 1: x: unbound variable\n1\nrc=0\n"],
    ["sh -c 'echo ${x?no}; echo b'", "sh: 1: x: no\nrc=2\n"],
    ["sh -c 'set -u; echo $x; echo b'", "sh: 1: x: parameter not set\nrc=2\n"],
    ["sh -c '(echo ${x?no}); echo $?'", "sh: 1: x: no\n2\nrc=0\n"],
    ["echo 'echo ${x?no}; echo b' | bash", "bash: line 1: x: no\nrc=1\n"],
    ["echo 'echo ${x?no}; echo b' | bash -s", "bash: line 1: x: no\nrc=1\n"],
    ["bash -c 'f() { echo ${x?no}; }; f; echo b'", "environment: line 1: x: no\nrc=127\n"],
    ["bash -c 'echo ${x?no} | cat; echo ${PIPESTATUS[@]}'", "bash: line 1: x: no\n127 0\nrc=0\n"],
    ["bash -c 'echo ${x?no} & wait $!; echo $?'", "bash: line 1: x: no\n127\nrc=0\n"],
    ["bash -c 'echo ${x@Z}; echo b'", "\nb\nrc=0\n"],
    ["bash -c 'echo ${1x}; echo b'", "bash: line 1: ${1x}: bad substitution\nrc=1\n"],
    ["echo 'echo ${1x}; echo b' > f; bash f", "f: line 1: ${1x}: bad substitution\nrc=1\n"],
    ["bash -c 'eval \"echo \\${x?no}\"; echo b'", "bash: line 1: x: no\nrc=127\n"],
    ["sh nofile", "sh: 0: cannot open nofile: No such file\nrc=2\n"],
    ["sh ./nofile", "sh: 0: cannot open ./nofile: No such file\nrc=2\n"],
    ["sh /", "rc=0\n"],
    ["bash /", "/: /: Is a directory\nrc=126\n"],
    ["bash ./nofile", "bash: ./nofile: No such file or directory\nrc=127\n"],
    ["mkdir -p d; sh d", "rc=0\n"],
    ["touch g; chmod 0 g; sh g", "sh: 0: cannot open g: Permission denied\nrc=2\n"],
    ["touch g; chmod 0 g; bash g", "bash: g: Permission denied\nrc=126\n"],
    ["bash -c 'bash nofile'", "bash: nofile: No such file or directory\nrc=127\n"],
    ["bash -c 'sh nofile'", "sh: 0: cannot open nofile: No such file\nrc=2\n"],
    ["sh -c 'bash nofile; sh nofile'", "bash: nofile: No such file or directory\nsh: 0: cannot open nofile: No such file\nrc=2\n"],
    ["echo 'bash nofile' > f; bash f", "bash: nofile: No such file or directory\nrc=127\n"],
    ["echo 'bash --zz' > f; bash f 2>&1 | head -1", "bash: --zz: invalid option\nrc=0\n"],
    ["echo 'echo ${x?no} | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n1 0\nrc=0\n"],
    ["echo 'echo ${x?no} & wait $!; echo $?' > f; bash f", "f: line 1: x: no\n1\nrc=0\n"],
    ["echo '(echo ${x?no}) | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n1 0\nrc=0\n"],
    ["echo '{ echo ${x?no}; } | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n1 0\nrc=0\n"],
    ["echo 'echo a | echo ${x?no}; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n0 1\nrc=0\n"],
    ["echo 'if echo ${x?no}; then :; fi | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n1 0\nrc=0\n"],
    ["echo 'f() { echo ${x?no}; }; f | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n1 0\nrc=0\n"],
    ["echo 'y=${x?no} | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n1 0\nrc=0\n"],
    ["echo 'cat <(echo ${x?no}); echo $?' > f; bash f", "f: line 1: x: no\n0\nrc=0\n"],
    ["echo '(trap \"echo T\" EXIT; echo ${x?no}); echo $?' > f; bash f", "f: line 1: x: no\nT\n1\nrc=0\n"],
    ["echo 'trap \"echo T $?\" EXIT; echo ${x?no}; echo $?' > f; bash f", "f: line 1: x: no\nT 0\nrc=1\n"],
    ["bash -c 'trap \"echo T \\$?\" EXIT; echo ${x?no}; echo $?'", "bash: line 1: x: no\nT 127\nrc=127\n"],
    ["bash -c '(echo ${x?no}) | cat; echo ${PIPESTATUS[@]}'", "bash: line 1: x: no\n1 0\nrc=0\n"],
    ["bash -c 'echo $((1/0)) | cat; echo ${PIPESTATUS[@]}'", "bash: line 1: 1/0: division by 0 (error token is \"0\")\n1 0\nrc=0\n"],
    ["bash -c '(echo $((1/0)); echo z); echo $?'", "bash: line 1: 1/0: division by 0 (error token is \"0\")\n1\nrc=0\n"],
    ["bash -c 'echo ${1x} | cat; echo ${PIPESTATUS[@]}'", "bash: line 1: ${1x}: bad substitution\n1 0\nrc=0\n"],
    ["echo 'set -u; echo $x | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: unbound variable\n1 0\nrc=0\n"],
    ["echo 'set -u; (echo $x; echo n); echo $?' > f; bash f", "f: line 1: x: unbound variable\n1\nrc=0\n"],
    ["echo 'echo ${x?no} | cat; echo $?' > f; sh f", "f: 1: x: no\n0\nrc=0\n"],
    ["echo '(echo ${x?no}); echo $?' > f; sh f", "f: 1: x: no\n2\nrc=0\n"],
    ["echo 'echo ${x?no} & wait $!; echo $?' > f; sh f", "f: 1: x: no\n2\nrc=0\n"],
    ["bash -c 'f() { nosuch; echo ${x?no}; }; f; echo b'", "environment: line 1: nosuch: command not found\nenvironment: line 1: x: no\nrc=127\n"],
    ["echo 'f() { echo ${x?no}; }; f; echo b' > f; bash f", "f: line 1: x: no\nrc=1\n"],
    ["bash -c 'f() { cd /nowhere; }; f; echo b'", "environment: line 1: cd: /nowhere: No such file or directory\nb\nrc=0\n"],
    ["bash -c 'echo ${x?no} || echo c; echo b'", "bash: line 1: x: no\nrc=127\n"],
  ])('%s', async (line, recorded) => {
    expect(await run(line)).toBe(recorded);
  });
});

describe("the name a message carries", () => {
  it.each([
    ["echo hi | sh -c 'cat > y; cat y'", "hi\nrc=0\n"],
    ["echo hi | sh -c 'true > x; cat'", "hi\nrc=0\n"],
    ["echo hi | sh -c 'pwd > /dev/null; cat'", "hi\nrc=0\n"],
    ["echo hi | sh -c 'echo a > x; cat'", "hi\nrc=0\n"],
    ["echo hi | bash -c 'ls / > x; cat'", "hi\nrc=0\n"],
    ["echo hi | bash -c 'ls / >/dev/null; cat'", "hi\nrc=0\n"],
    ["echo hi | bash -c 'ls / | wc -l >/dev/null; cat'", "hi\nrc=0\n"],
    ["echo hi | sh -c 'true; cat > y'; cat y", "hi\nrc=0\n"],
    ["echo hi | sh -c 'cat y0 2>/dev/null; cat > y'; cat y", "hi\nrc=0\n"],
    ["echo hi | bash -c '{ cat; } > y; cat y'", "hi\nrc=0\n"],
    ["echo hi | bash -c '(cat) > y; cat y'", "hi\nrc=0\n"],
    ["echo hi | bash -c 'cat - > y; wc -l y; cat'", "1 y\nrc=0\n"],
    ["echo hi | bash -c 'cat - | tr h H'", "Hi\nrc=0\n"],
    ["echo hi | bash -c 'read a; echo $a'", "hi\nrc=0\n"],
    ["echo hi | bash -c 'read a > x; echo $a'", "hi\nrc=0\n"],
    ["printf 'a\\nb\\nc\\n' | bash -c 'read a; cat'", "b\nc\nrc=0\n"],
    ["printf 'a\\nb\\nc\\n' | bash -c 'read a; cat > y; cat y'", "b\nc\nrc=0\n"],
    ["printf 'a\\nb\\nc\\n' | bash -c 'head -1; cat'", "a\nrc=0\n"],
    ["printf 'a\\nb\\n' | sh -c 'while read l; do echo \"[$l]\"; done > y; cat y'", "[a]\n[b]\nrc=0\n"],
    ["/bin/sh -c nosuch", "/bin/sh: 1: nosuch: not found\nrc=127\n"],
    ["/bin/sh -c 'echo $0'", "/bin/sh\nrc=0\n"],
    ["/bin/bash -c 'echo $0'", "/bin/bash\nrc=0\n"],
    ["/usr/bin/dash -c 'echo $0; nosuch'", "/usr/bin/dash\n/usr/bin/dash: 1: nosuch: not found\nrc=127\n"],
    ["echo nosuch | /bin/sh", "/bin/sh: 1: nosuch: not found\nrc=127\n"],
    ["/bin/sh -c 'fi'", "/bin/sh: 1: Syntax error: \"fi\" unexpected\nrc=2\n"],
    ["/bin/sh nofile", "/bin/sh: 0: cannot open nofile: No such file\nrc=2\n"],
    ["echo 'nosuch' > lib; echo '. ./lib' > f; bash f", "./lib: line 1: nosuch: command not found\nrc=127\n"],
    ["echo 'g() { nosuch; }' > lib; printf '. ./lib\\n\\ng\\nnosuch\\n' > f; bash f", "./lib: line 1: nosuch: command not found\nf: line 4: nosuch: command not found\nrc=127\n"],
    ["printf 'f() {\\n nosuch\\n}\\nf\\n' > f; bash f", "f: line 2: nosuch: command not found\nrc=127\n"],
    ["bash -c '. ./lib; g; nosuch'", "bash: line 1: ./lib: No such file or directory\nbash: line 1: g: command not found\nbash: line 1: nosuch: command not found\nrc=127\n"],
    ["bash -c 'f() { nosuch; }; f; nosuch'", "environment: line 1: nosuch: command not found\nbash: line 1: nosuch: command not found\nrc=127\n"],
    ["echo 'echo ${x?no}' > lib; echo '. ./lib' > f; bash f", "./lib: line 1: x: no\nrc=1\n"],
    ["echo 'fi' > lib; printf 'echo a\\n. ./lib\\n' > f; bash f", "a\n./lib: line 1: syntax error near unexpected token `fi'\n./lib: line 1: `fi'\nrc=2\n"],
    ["echo 'nosuch' > lib; bash -c '. ./lib'", "./lib: line 1: nosuch: command not found\nrc=127\n"],
    ["echo 'cd /nowhere' > lib; bash -c '. ./lib'", "./lib: line 1: cd: /nowhere: No such file or directory\nrc=1\n"],
    ["echo 'nosuch' > lib; echo '. ./lib' > f; sh f", "f: 1: ./lib: nosuch: not found\nrc=127\n"],
    ["sh -c 'f() { nosuch; }; f'", "sh: 1: nosuch: not found\nrc=127\n"],
    ["bash -c 'f() { eval \"nosuch\"; }; f'", "environment: line 1: nosuch: command not found\nrc=127\n"],
    ["g() { nosuch; }; g", "environment: line 1: nosuch: command not found\nrc=127\n"],
    ["bash -c 'f() { echo hi > /nowhere/x; }; f'", "environment: line 1: /nowhere/x: No such file or directory\nrc=1\n"],
    ["bash -c 'f() { (nosuch); }; f'", "environment: line 1: nosuch: command not found\nrc=127\n"],
    ["bash -c 'f() { y=$(nosuch); }; f'", "environment: line 1: nosuch: command not found\nrc=127\n"],
    ["bash -c 'f() { nosuch | cat; }; f'", "environment: line 1: nosuch: command not found\nrc=0\n"],
    ["echo 'echo $((1/0)) & wait $!; echo $?' > f; bash f", "f: line 1: 1/0: division by 0 (error token is \"0\")\n1\nrc=0\n"],
    ["echo 'echo $x${x?no} & wait $!; echo $?; echo next' > f; bash f", "f: line 1: x: no\n1\nnext\nrc=0\n"],
    ["printf 'nosuch\\ncd /nowhere\\necho ${x?a}\\n' > lib; echo '. ./lib' > f; sh f", "f: 1: ./lib: nosuch: not found\nf: 2: cd: can't cd to /nowhere\nf: 3: ./lib: x: a\nrc=2\n"],
    ["printf 'echo a >/nowhere/x\\n./no\\nread -z\\nexport 1=2\\n' > lib; echo '. ./lib' > f; sh f", "f: 1: ./lib: cannot create /nowhere/x: Directory nonexistent\nf: 2: ./lib: ./no: Permission denied\nf: 3: read: Illegal option -z\nf: 4: export: 1: bad variable name\nrc=2\n"],
    ["printf 'g() { nosuch; }\\ng\\n' > lib; echo '. ./lib; g; nosuch' > f; sh f", "f: 1: ./lib: nosuch: not found\nf: 1: nosuch: not found\nf: 1: nosuch: not found\nrc=127\n"],
    ["printf 'fi\\n' > lib; echo '. ./lib' > f; sh f", "f: 1: ./lib: Syntax error: \"fi\" unexpected\nrc=2\n"],
    ["printf 'g() { nosuch; }\\n' > f; echo g >> f; sh f", "f: 1: nosuch: not found\nrc=127\n"],
    ["printf 'nosuch\\n' > lib; sh -c '. ./lib; nosuch'", "sh: 1: ./lib: nosuch: not found\nsh: 1: nosuch: not found\nrc=127\n"],
    ["printf 'nosuch\\n' > lib; sh -c 'eval \". ./lib\"; eval nosuch'", "sh: 1: ./lib: nosuch: not found\nsh: 1: eval: nosuch: not found\nrc=127\n"],
    ["printf 'x=$(nosuch)\\necho $(cd /no)\\n(nosuch)\\nnosuch | cat\\n' > lib; sh -c '. ./lib'", "sh: 1: ./lib: nosuch: not found\nsh: 2: cd: can't cd to /no\n\nsh: 3: ./lib: nosuch: not found\nsh: 4: ./lib: nosuch: not found\nrc=0\n"],
    ["printf '. ./lib2\\nnosuch\\n' > lib; echo nosuch > lib2; sh -c '. ./lib'", "sh: 1: ./lib2: nosuch: not found\nsh: 2: ./lib: nosuch: not found\nrc=127\n"],
    ["bash -c 'echo $0; nosuch' foo", "foo\nfoo: line 1: nosuch: command not found\nrc=127\n"],
    ["bash -c 'fi' foo", "foo: -c: line 1: syntax error near unexpected token `fi'\nfoo: -c: line 1: `fi'\nrc=2\n"],
    ["bash -c '. ./no; echo $0 ${BASH_SOURCE[0]}' foo", "foo: line 1: ./no: Permission denied\nfoo\nrc=0\n"],
    ["sh -c 'fi' foo", "foo: 1: Syntax error: \"fi\" unexpected\nrc=2\n"],
    ["sh -c 'eval \"echo \\${x?a}\"'", "sh: 1: eval: x: a\nrc=2\n"],
    ["sh -c 'eval fi'", "sh: 1: eval: Syntax error: \"fi\" unexpected\nrc=2\n"],
    ["sh -c 'eval \"cd /no\"'", "sh: 1: cd: can't cd to /no\nrc=2\n"],
    ["/bin/sh -c 'f() { nosuch; }; eval f'", "/bin/sh: 1: eval: nosuch: not found\nrc=127\n"],
    ["/bin/bash", "rc=0\n"],
    ["/usr/bin/sh -Z", "/usr/bin/sh: 0: Illegal option -Z\nrc=2\n"],
    ["/bin/bash -c 'bash -c nosuch; sh -c nosuch; /bin/sh -c nosuch; /bin/bash -c nosuch; dash -c nosuch'", "bash: line 1: nosuch: command not found\nsh: 1: nosuch: not found\n/bin/sh: 1: nosuch: not found\n/bin/bash: line 1: nosuch: command not found\ndash: 1: nosuch: not found\nrc=127\n"],
    ["/bin/sh -c 'bash -c nosuch; sh -c nosuch; /bin/sh -c nosuch; /bin/bash -c nosuch; dash -c nosuch'", "bash: line 1: nosuch: command not found\nsh: 1: nosuch: not found\n/bin/sh: 1: nosuch: not found\n/bin/bash: line 1: nosuch: command not found\ndash: 1: nosuch: not found\nrc=127\n"],
    ["/bin/sh -c 'env nosuch; ls /nono; cat < /nono'", "env: ‘nosuch’: No such file or directory\nls: cannot access '/nono': No such file or directory\n/bin/sh: 1: cannot open /nono: No such file\nrc=2\n"],
    ["echo hi | sh -c 'env > x; cat'", "hi\nrc=0\n"],
    ["echo hi | sh -c 'env cat; cat'", "hi\nrc=0\n"],
    ["echo hi | sh -c 'env A=1 pwd > x; cat'", "hi\nrc=0\n"],
    ["echo 'eval \"echo \\${x?no}\" | cat; echo ${PIPESTATUS[@]}' > f; bash f", "f: line 1: x: no\n1 0\nrc=0\n"],
    ["echo 'nosuch; echo $(cd /no)' > f; bash -c '. ./f' x", "./f: line 1: nosuch: command not found\n./f: line 1: cd: /no: No such file or directory\n\nrc=0\n"],
  ])('%s', async (line, recorded) => {
    expect(await run(line)).toBe(recorded);
  });
});

describe('sh looks a command up on the disk, so every command the machine answers has its file', () => {
  it.each([
    'chrt', 'exportfs', 'finger', 'getfacl', 'ionice', 'locale', 'loginctl', 'mktemp', 'rev', 'rgrep', 'setfacl', 'showmount', 'stty',
    'taskset', 'tput', 'tty',
  ])('%s', async (name) => {
    const machine = new LinuxServer('linux-server', 'Q', 0, 0);
    expect(await machine.executeCommand(`sh -c 'command -v ${name}'`)).toMatch(new RegExp(`^/usr/s?bin/${name}$`));
    expect(await machine.executeCommand(`sh -c 'command -v ls'`)).toBe('/usr/bin/ls');
  });
});

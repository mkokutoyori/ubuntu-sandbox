/*
 * bash's invocation, ported from shell.c of bash 5.2.21 (the Ubuntu noble orig tarball, sha256 ec21ab4e…; parse_long_options,
 * parse_shell_options, show_shell_usage, run_startup_files; version.c show_shell_version) and measured on the real bash
 * 5.2.21 of the dev container (scratchpad gen45/real.py, run from /tmp/ff with 2>&1 and the status in brackets; the
 * 'line 1: ' prefix of bash -c is dropped on both sides). Long options were split into letter bundles, so --login ran
 * as -l -o -g -i -n and executed nothing, --version printed nothing, an unknown option was accepted, a login shell named
 * itself -bash, /etc/profile.d ran twice, ~/.bash_profile was looked up under the account's home instead of $HOME, a
 * script or stdin ran no startup file, BASH_ENV was ignored by a login shell, -c took the word after it as the
 * command even when it was an option, `+B` / `set +B` were stored and brace expansion went on regardless, and
 * `shopt login_shell` stayed off in a login shell. dash and sh (dash 0.5.12 of the same container) are measured too:
 * their errors, their -o names, and the startup files of a login dash.
 *
 * Measured against the commit before (git stash on src): 65 of 72 cases fall. Seven pass either way: `bash -c 'echo
 * $0 $1 $2' a b c`, `bash -xc 'echo hi'`, `bash nosuch.sh` and `bash -s -c 'echo hi' a` are witnesses of the plain -c
 * and script paths the parser now carries; `bash --debug -c 'echo hi'` ran before by accident of the letter split;
 * `bash -c 'echo $BASHOPTS'` is the non-login witness of the login_shell entry; `ENV=e.sh dash -c` reads no ENV
 * either way, since a non-interactive dash never does.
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
  ["bash --version", "GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)\nCopyright (C) 2022 Free Software Foundation, Inc.\nLicense GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>\n\nThis is free software; you are free to change and redistribute it.\nThere is NO WARRANTY, to the extent permitted by law.\n[0]"],
  ["bash --version -c 'echo x'", "GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)\nCopyright (C) 2022 Free Software Foundation, Inc.\nLicense GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>\n\nThis is free software; you are free to change and redistribute it.\nThere is NO WARRANTY, to the extent permitted by law.\n[0]"],
  ["bash --help", "GNU bash, version 5.2.21(1)-release-(x86_64-pc-linux-gnu)\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\nType `bash -c \"help set\"' for more information about shell options.\nType `bash -c help' for more information about shell builtin commands.\nUse the `bashbug' command to report bugs.\n\nbash home page: <http://www.gnu.org/software/bash>\nGeneral help using GNU software: <http://www.gnu.org/gethelp/>\n[0]"],
  ["bash --foo", "bash: --foo: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash --LOGIN -c :", "bash: --LOGIN: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash --log -c :", "bash: --log: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash --login=yes -c :", "bash: --login=yes: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash --rcfile", "bash: rcfile: option requires an argument\n[2]"],
  ["bash -c", "bash: -c: option requires an argument\n[2]"],
  ["bash -l --login -c :", "bash: --: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash -Z -c :", "bash: -Z: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash --wordexp -c :", "bash: --wordexp: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash --protected -c :", "bash: --protected: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["bash -login -c 'echo $0 ok'", "bash ok\n[0]"],
  ["bash -norc -c 'echo ok'", "ok\n[0]"],
  ["bash -foo -c :", "bash: line 0: bash: -c: invalid option name\n[2]"],
  ["bash -l -c 'echo $0'", "bash\n[0]"],
  ["bash -c -x 'echo hi'", "+ echo hi\nhi\n[0]"],
  ["bash -c 'echo $0 $1 $2' a b c", "a b c\n[0]"],
  ["bash -xc 'echo hi'", "+ echo hi\nhi\n[0]"],
  ["bash -o pipefail -c 'echo $SHELLOPTS'", "braceexpand:hashall:interactive-comments:pipefail\n[0]"],
  ["bash -o nosuch -c :", "bash: line 0: bash: nosuch: invalid option name\n[2]"],
  ["bash -O extglob -c 'shopt extglob'", "extglob        \ton\n[0]"],
  ["bash -O nosuch -c :", "bash: line 0: nosuch: invalid shell option name\n[2]"],
  ["bash +B -c 'echo {a,b}'", "{a,b}\n[0]"],
  ["bash -- -c", "bash: -c: No such file or directory\n[127]"],
  ["echo 'echo $1 $2 $0' | bash -s x y", "x y bash\n[0]"],
  ["bash nosuch.sh", "bash: nosuch.sh: No such file or directory\n[127]"],
  ["bash -l -c 'shopt login_shell'; bash -c 'shopt login_shell'", "login_shell    \ton\nlogin_shell    \toff\n[1]"],
  ["bash --posix -c 'echo $SHELLOPTS; shopt -o posix'", "braceexpand:hashall:interactive-comments:posix\nposix          \ton\n[0]"],
  ["bash --noediting -c 'echo hi'", "hi\n[0]"],
  ["bash --debug -c 'echo hi'", "hi\n[0]"],
  ["bash --restricted -c 'cd /'", "bash: cd: restricted\n[1]"],
  ["bash --init-file", "bash: init-file: option requires an argument\n[2]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash -l -c 'echo cmd'", "BP\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; rm .bash_profile; bash -l -c 'echo cmd'", "BL\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; rm .bash_profile .bash_login; bash -l -c 'echo cmd'", "PR\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash --login -c 'echo cmd'", "BP\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash -login -c 'echo cmd'", "BP\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash --noprofile -l -c 'echo cmd'", "cmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash -l --noprofile -c 'echo cmd'", "bash: --: invalid option\nUsage:\tbash [GNU long option] [option] ...\n\tbash [GNU long option] [option] script-file ...\nGNU long options:\n\t--debug\n\t--debugger\n\t--dump-po-strings\n\t--dump-strings\n\t--help\n\t--init-file\n\t--login\n\t--noediting\n\t--noprofile\n\t--norc\n\t--posix\n\t--pretty-print\n\t--rcfile\n\t--restricted\n\t--verbose\n\t--version\nShell options:\n\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)\n\t-abefhkmnptuvxBCEHPT or -o option\n[2]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash --rcfile r.sh -c 'echo cmd'", "cmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash --norc -c 'echo cmd'", "cmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; BASH_ENV=e.sh bash -c 'echo cmd'", "ENV\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; BASH_ENV=e.sh bash -l -c 'echo cmd'", "BP\nENV\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; BASH_ENV=e.sh bash --posix -c 'echo cmd'", "cmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; bash --posix -l -c 'echo cmd'", "cmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; BASH_ENV=e.sh bash --noprofile -l -c 'echo cmd'", "ENV\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; printf 'echo $0 $1\\n' > s.sh; bash -l s.sh a", "BP\ns.sh a\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; printf 'echo $0 $1\\n' > s.sh; BASH_ENV=e.sh bash s.sh a", "ENV\ns.sh a\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; echo 'echo cmd' | bash -l", "BP\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; echo 'echo cmd' | BASH_ENV=e.sh bash", "ENV\ncmd\n[0]"],
  ["bash -l -c 'echo \"${PS1-unset}\"'", "unset\n[0]"],
  ["bash -o -c 'echo ran'", "bash: line 0: bash: -c: invalid option name\n[2]"],
  ["bash -co errexit 'echo $SHELLOPTS'", "braceexpand:errexit:hashall:interactive-comments\n[0]"],
  ["bash +O extglob -c 'shopt extglob'", "extglob        \toff\n[1]"],
  ["bash -O extglob -O nosuch -c 'echo ran'", "bash: line 0: nosuch: invalid shell option name\n[2]"],
  ["bash +i -c 'echo $-'", "hBc\n[0]"],
  ["bash -s -c 'echo hi' a", "hi\n[0]"],
  ["bash -l -c '(shopt login_shell); echo $BASHOPTS'", "login_shell    \ton\ncheckwinsize:cmdhist:complete_fullquote:extquote:force_fignore:globasciiranges:globskipdots:hostcomplete:interactive_comments:login_shell:patsub_replacement:progcomp:promptvars:sourcepath\n[0]"],
  ["bash -c 'echo $BASHOPTS'", "checkwinsize:cmdhist:complete_fullquote:extquote:force_fignore:globasciiranges:globskipdots:hostcomplete:interactive_comments:patsub_replacement:progcomp:promptvars:sourcepath\n[0]"],
  ["bash -c 'shopt -s login_shell; echo $?; shopt login_shell'", "0\nlogin_shell    \toff\n[1]"],
  ["bash -c 'set +B; echo {a,b}; set -B; echo {a,b}'", "{a,b}\na b\n[0]"],
  ["dash --login -c :", "dash: 0: Illegal option --\n[2]"],
  ["sh --login -c :", "sh: 0: Illegal option --\n[2]"],
  ["dash -Z -c :", "dash: 0: Illegal option -Z\n[2]"],
  ["dash -c", "dash: 0: -c requires an argument\n[2]"],
  ["dash -o nosuch -c :", "dash: 0: Illegal option -o nosuch\n[2]"],
  ["dash -c -x 'echo hi'", "+ echo hi\nhi\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; dash -l -c 'echo cmd'", "PR\ncmd\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; sh -l -c 'echo $0'", "PR\nsh\n[0]"],
  ["export HOME=/tmp/ff/h; mkdir -p $HOME; cd $HOME; printf 'echo BP\\n' > .bash_profile; printf 'echo BL\\n' > .bash_login; printf 'echo PR\\n' > .profile; printf 'echo RC\\n' > .bashrc; printf 'echo RCF\\n' > r.sh; printf 'echo ENV\\n' > e.sh; ENV=e.sh dash -c 'echo cmd'", "cmd\n[0]"],
];

describe('bash invocation options and startup files against the real bash 5.2.21', () => {
  it.each(CASES)('%s', async (line, expected) => {
    const machine = await lab();
    const answer = await machine.executeCommand(`cd /tmp/ff; ${line} 2>&1; echo "[$?]"`);
    expect(normalise(answer)).toBe(expected);
  });
});

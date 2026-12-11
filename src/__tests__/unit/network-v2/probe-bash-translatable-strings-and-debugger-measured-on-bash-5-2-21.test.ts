/*
 * bash's translatable strings and debugger start, ported from bash 5.2.21 (the Ubuntu noble orig tarball, sha256
 * ec21ab4e…): $"…" outside double quotes is a double-quoted word that the C locale leaves untranslated (parse.y,
 * locale_expand in locale.c); -D / --dump-strings print each one as "…" and --dump-po-strings as a po entry
 * (mk_msgstr: \ and " escaped, a newline as 
"<NL>"), both setting read_but_dont_execute, so the startup files are
 * read for their strings and nothing runs; --debugger sources /usr/share/bashdb/bashdb-main.inc and, when it is absent,
 * warns and goes on (start_debugger in shell.c). Measured on the real bash 5.2.21 of the dev container (scratchpad
 * gen48, gen45/real.py, run from /tmp/ff with 2>&1 and the status in brackets; the 'line 1: ' prefix is dropped on both
 * sides): strings inside $( ), <( ) and ${ } are dumped, those in backticks and here-documents are not, and a $"…" in a
 * ${…:-…} operand is a quoted word too. Before, $"x" expanded to $x, -D and the dump options printed nothing and ran
 * the script, and --debugger was silent.
 *
 * Measured against the commit before (git stash on src): 28 of 35 cases fall. Seven pass either way: `\$"no"` and
 * `"a $"b" c"` are the witnesses that a `$` escaped or inside double quotes opens no translatable string; `-D` on an
 * unterminated `$"x` already failed with the lexer's message; and the four `-n` / `set -n` cases are the witnesses
 * of the noexec mode the dumps run under (a process substitution and a DEBUG trap body are simple commands that
 * noexec already stops).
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
  ["bash -c 'echo $\"hello world\"'", "hello world\n[0]"],
  ["bash -c 'x=1; echo $\"v=$x\"'", "v=1\n[0]"],
  ["bash -c 'shopt -s noexpand_translation; x=1; echo $\"v=$x\"'", "v=1\n[0]"],
  ["bash -c 'echo $\"a\\tb\"'", "a\\tb\n[0]"],
  ["bash -c 'echo $\"\" | od -c | head -1'", "0000000  \\n\n[0]"],
  ["bash -c 'x=$\"m\"; echo \"$x\"'", "m\n[0]"],
  ["bash -c 'echo \\$\"no\"'", "$no\n[0]"],
  ["bash -c 'echo a$\"b\"c'", "abc\n[0]"],
  ["bash -c 'echo \"a $\"b\" c\"'", "a $b c\n[0]"],
  ["bash -c 'echo ${u:-$\"d\"} \"${u:-$\"q\"}\"'", "d q\n[0]"],
  ["bash -c 'echo $(echo $\"in\")'", "in\n[0]"],
  ["bash -D -c 'echo $\"hello\" $\"x y\"; echo plain'", "\"hello\"\n\"x y\"\n[0]"],
  ["bash --dump-strings -c 'echo \"q\" $\"a\\\"b\"'", "\"a\\\"b\"\n[0]"],
  ["bash --dump-po-strings -c 'echo $\"hello\"; echo $\"two\"'", "#: -c:1\nmsgid \"hello\"\nmsgstr \"\"\n#: -c:1\nmsgid \"two\"\nmsgstr \"\"\n[0]"],
  ["bash --dump-po-strings -c 'echo $\"v=$x\" $\"say \\\"hi\\\"\"\necho $\"l2\"'", "#: -c:1\nmsgid \"v=$x\"\nmsgstr \"\"\n#: -c:1\nmsgid \"say \\\\\\\"hi\\\\\\\"\"\nmsgstr \"\"\n#: -c:2\nmsgid \"l2\"\nmsgstr \"\"\n[0]"],
  ["bash --dump-po-strings -c 'echo $\"\" $\"a\nb\" $(echo $\"in\") ${u:-$\"d\"}\necho \"$\"q\"\"'", "#: -c:1\nmsgid \"\"\nmsgstr \"\"\n#: -c:1\nmsgid \"\"\n\"a\\n\"\n\"b\"\nmsgstr \"\"\n#: -c:2\nmsgid \"in\"\nmsgstr \"\"\n#: -c:2\nmsgid \"d\"\nmsgstr \"\"\n[0]"],
  ["bash -D -c 'echo \"$(echo $\"in\")\" `echo $\"bq\"` <(echo $\"ps\")'", "\"in\"\n\"ps\"\n[0]"],
  ["bash -D -c 'echo $\"a\"\nif\necho $\"b\"'", "\"a\"\n\"b\"\nbash: -c: line 4: syntax error: unexpected end of file\n[2]"],
  ["bash -D -c 'echo $\"x'", "bash: -c: unexpected EOF while looking for matching `\"'\n[2]"],
  ["bash -D -c 'touch made; echo $\"x\"'; ls made", "\"x\"\nls: cannot access 'made': No such file or directory\n[2]"],
  ["printf 'echo $\"m1\"\\necho $\"m2\"\\n' > d.sh; bash --dump-po-strings d.sh", "#: d.sh:1\nmsgid \"m1\"\nmsgstr \"\"\n#: d.sh:2\nmsgid \"m2\"\nmsgstr \"\"\n[0]"],
  ["printf 'echo $\"m1\"\\n' > d.sh; bash -D d.sh", "\"m1\"\n[0]"],
  ["printf 'echo $\"in\"\\n' | bash -D", "\"in\"\n[0]"],
  ["printf 'echo $\"in\"\\n' | bash --dump-po-strings", "#: bash:1\nmsgid \"in\"\nmsgstr \"\"\n[0]"],
  ["printf 'echo ENV $\"e\"\\n' > e.sh; BASH_ENV=e.sh bash --dump-po-strings -c 'echo $\"x\"'", "#: e.sh:1\nmsgid \"e\"\nmsgstr \"\"\n#: -c:1\nmsgid \"x\"\nmsgstr \"\"\n[0]"],
  ["printf 'echo ENV $\"e\"\\n' > e.sh; BASH_ENV=/tmp/ff/e.sh bash -D -c :", "\"e\"\n[0]"],
  ["printf 'cat <<E\\n$\"h\"\\nE\\n' > hd.sh; bash -D hd.sh; bash hd.sh", "$\"h\"\n[0]"],
  ["bash --debugger -c 'echo hi'", "bash: /usr/share/bashdb/bashdb-main.inc: No such file or directory\nbash: warning: cannot start debugger; debugging mode disabled\nhi\n[0]"],
  ["bash --debugger -c 'shopt extdebug; echo $-'", "bash: /usr/share/bashdb/bashdb-main.inc: No such file or directory\nbash: warning: cannot start debugger; debugging mode disabled\nextdebug       \toff\nhBc\n[0]"],
  ["echo 'echo $0' | bash --debugger", "bash: /usr/share/bashdb/bashdb-main.inc: No such file or directory\nbash: warning: cannot start debugger; debugging mode disabled\nbash\n[0]"],
  ["printf 'echo in-script\\n' > s.sh; bash --debugger s.sh", "s.sh: /usr/share/bashdb/bashdb-main.inc: No such file or directory\ns.sh: warning: cannot start debugger; debugging mode disabled\nin-script\n[0]"],
  ["bash -n -c 'cat <(touch pp); echo x'; ls pp", "ls: cannot access 'pp': No such file or directory\n[2]"],
  ["bash -n -c 'trap \"echo dbg\" DEBUG; echo x'", "[0]"],
  ["bash -c 'trap \"echo dbg\" DEBUG; set -n; echo x'", "dbg\n[0]"],
  ["bash -c 'set -n; cat <(touch pp)'; ls pp", "ls: cannot access 'pp': No such file or directory\n[2]"],
];

describe('bash translatable strings, dumps and debugger start against the real bash 5.2.21', () => {
  it.each(CASES)('%s', async (line, expected) => {
    const machine = await lab();
    const answer = await machine.executeCommand(`cd /tmp/ff; ${line} 2>&1; echo "[$?]"`);
    expect(normalise(answer)).toBe(expected);
  });
});

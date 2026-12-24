/**
 * Les couleurs d'un terminal Linux, mesurees sur les outils eux-memes.
 *
 * Autorite : les sources de jammy lues depuis archive.ubuntu.com : coreutils 8.32
 * (src/ls.c), diffutils 3.8 (src/util.c, normal.c, context.c, side.c), systemd
 * 249.11 (systemctl-list-units.c, systemctl-show.c, format-table.c, logs-show.c,
 * terminal-util), util-linux 2.37.2 (sys-utils/dmesg.c), apt 2.4.5
 * (apt-private/private-output.cc). Les attendus de ls et de diff sont des captures
 * de `ls --color=always` et `diff --color=always` sur une machine Ubuntu, faites
 * sur les memes fichiers.
 *
 * Discrimination : 15 cas sur 17 tombent sur 32beffdbf. Passent des deux cotes :
 * - « nothing is coloured in a pipe, in a file or for a captured command » (temoin) ;
 * - « the root prompt and sudo ls stay plain » (temoin : base-files ne colore pas
 *   l'invite de root, et sudo ne connait pas l'alias).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const visible = (text: string): string => text.replaceAll('\x1b', '^[');

const FILES = [
  'mkdir dir sticky open both', 'touch a.tar.gz pic.JPG plain run.sh setu setg', "touch 'with space'",
  'chmod 755 run.sh setu setg', 'chmod u+s setu', 'chmod g+s setg', 'chmod 1755 sticky', 'chmod 777 open', 'chmod 1777 both',
  'ln -s dir todir', 'ln -s run.sh torun', 'ln -s nowhere dead', 'ln -s plain toplain', 'mkfifo pipe',
  "printf 'a\\nb\\nc\\n' > one", "printf 'a\\nB\\nc\\nd' > two",
];

describe('the Linux terminal is coloured where a real Ubuntu terminal is', () => {
  let machine: LinuxMachine;
  let session: LinuxShellSession;
  const type = async (line: string): Promise<string> => visible(await machine.executeCommandInSession(line, session));

  beforeEach(async () => {
    restoreProductionDefaults();
    machine = createDevice('linux-server', 0, 0) as LinuxMachine;
    session = machine.openShellSession({ user: 'root', readsTerminal: true });
    for (const line of ['mkdir /work', 'cd /work', ...FILES]) await type(line);
  });

  it('ls paints names from LS_COLORS, extensions included', async () => {
    expect((await type('ls -1')).split('\n')).toEqual([
      '^[[0m^[[01;31ma.tar.gz^[[0m', '^[[30;42mboth^[[0m', '^[[40;31;01mdead^[[0m', '^[[01;34mdir^[[0m', 'one', '^[[34;42mopen^[[0m',
      '^[[01;35mpic.JPG^[[0m', '^[[40;33mpipe^[[0m', 'plain', '^[[01;32mrun.sh^[[0m', '^[[30;43msetg^[[0m', '^[[37;41msetu^[[0m',
      '^[[37;44msticky^[[0m', '^[[01;36mtodir^[[0m', '^[[01;36mtoplain^[[0m', '^[[01;36mtorun^[[0m', 'two', "'with space'",
    ]);
  });

  it('ls -l paints the target of a link with the colour of the target', async () => {
    const listed = await type('ls -l');
    expect(listed).toContain('^[[01;36mtodir^[[0m -> ^[[01;34mdir^[[0m\n');
    expect(listed).toContain('^[[01;36mtorun^[[0m -> ^[[01;32mrun.sh^[[0m\n');
    expect(listed).toContain('^[[01;36mtoplain^[[0m -> plain\n');
    expect(listed).toContain('^[[40;31;01mdead^[[0m -> ^[[40;31;01mnowhere^[[0m\n');
  });

  it('ls -F leaves the indicator out of the colour', async () => {
    const listed = (await type('ls -1F')).split('\n');
    expect(listed).toContain('^[[01;34mdir^[[0m/');
    expect(listed).toContain('^[[01;32mrun.sh^[[0m*');
    expect(listed).toContain('^[[01;36mtodir^[[0m@');
  });

  it('a name that needs quoting is quoted on a terminal, and QUOTING_STYLE decides', async () => {
    expect(await type("ls -d 'with space'")).toBe("'with space'");
    expect(await type("QUOTING_STYLE=c ls -d plain")).toBe('"plain"');
    expect(await type("QUOTING_STYLE=zz ls -d plain")).toContain('ls: ignoring invalid value of environment variable QUOTING_STYLE: ');
    expect(await type("ls -N -d 'with space'")).toBe('with space');
    expect(await type("ls -d 'with space' | cat")).toBe('with space');
  });

  it('LS_COLORS changed by the user decides, and an unreadable one is refused', async () => {
    expect(await type("LS_COLORS='di=35:*.gz=4;33:ln=target' ls -1 --color")).toMatch(/\^\[\[4;33ma\.tar\.gz\^\[\[0m[\s\S]*\^\[\[35mdir\^\[\[0m[\s\S]*\^\[\[35mtodir\^\[\[0m/);
    const refused = await type("LS_COLORS='zz=35' ls -d --color dir");
    expect(refused).toContain('unrecognized prefix: ');
    expect(refused).toContain('ls: unparsable value for LS_COLORS environment variable');
    expect(refused).not.toContain('^[');
  });

  it('without LS_COLORS the built-in colours apply only to a terminal dircolors knows', async () => {
    expect(await type('LS_COLORS= ls -d --color dir a.tar.gz')).toBe('a.tar.gz  ^[[0m^[[01;34mdir^[[0m');
    expect(await type('LS_COLORS= TERM=dumb ls -d --color dir')).toBe('dir');
  });

  it('the accounts every machine is born with read the skeleton start-up files', async () => {
    for (const user of ['alice', 'bob', 'carl', 'dave']) {
      const own = machine.openShellSession({ user, readsTerminal: true });
      expect(visible(await machine.executeCommandInSession('ls -d /work', own))).toBe('^[[0m^[[01;34m/work^[[0m');
      expect(await machine.executeCommandInSession('echo "$PS1"', own)).toContain('\\[\\033[01;32m\\]\\u@\\h');
    }
  });

  it('diff --color paints the normal, unified, context and side-by-side formats', async () => {
    expect(await type('diff --color one two')).toBe([
      '^[[36m2c2^[[0m', '^[[31m< b^[[0m', '---', '^[[32m> B^[[0m', '^[[36m3a4^[[0m', '^[[32m> d^[[0m', '\\ No newline at end of file',
    ].join('\n'));
    expect(await type('diff -u --label x --label y --color one two')).toBe([
      '^[[1m--- x^[[0m', '^[[1m+++ y^[[0m', '^[[36m@@ -1,3 +1,4 @@^[[0m', ' a', '^[[31m-b^[[0m', '^[[32m+B^[[0m', ' c', '^[[32m+d^[[0m', '\\ No newline at end of file',
    ].join('\n'));
    expect(await type('diff -c --label x --label y --color one two')).toBe([
      '^[[1m*** x^[[0m', '^[[1m--- y^[[0m', '***************', '^[[36m*** 1,3 ****^[[0m', '^[[31m  a^[[0m', '^[[31m! b^[[0m', '^[[31m  c^[[0m',
      '^[[36m--- 1,4 ----^[[0m', '^[[32m  a^[[0m', '^[[32m! B^[[0m', '^[[32m  c^[[0m', '^[[32m+ d^[[0m', '\\ No newline at end of file',
    ].join('\n'));
    expect(await type('diff -y -W 30 --color one two')).toBe('a\t\ta\nb\t      |\tB\nc\t\tc\n^[[32m\t      >\td^[[0m');
  });

  it('diff --palette and --color=WHEN are evaluated', async () => {
    expect(await type("diff --color --palette='ad=1;35:de=33' one two")).toContain('^[[33m< b^[[0m\n---\n^[[1;35m> B^[[0m');
    expect(await type("diff --color --palette='zz=1' one two")).toContain('diff: unparsable value for --palette');
    expect(await type('diff --color=blue one two')).toBe("diff: invalid color 'blue'\ndiff: Try 'diff --help' for more information.");
    expect(await type('diff --color=always one two | cat')).toContain('^[[31m< b^[[0m');
    expect(await type('diff --color=never one two')).not.toContain('^[');
  });

  it('systemctl underlines its headings and paints the states', async () => {
    const files = await type('systemctl list-unit-files');
    expect(files.split('\n')[0]).toMatch(/^\^\[\[0m\^\[\[0;4mUNIT FILE +\^\[\[0m\^\[\[0m\^\[\[0;4m STATE +\^\[\[0m/);
    expect(files).toMatch(/\^\[\[0;1;32menabled +\^\[\[0m/);
    expect(files).toMatch(/\^\[\[0;1;31mdisabled *\^\[\[0m/);
    const units = await type('systemctl list-units');
    expect(units).toMatch(/\^\[\[0;1;39m\d+ loaded units listed\.\^\[\[0m Pass --all/);
    expect(await type('systemctl')).toBe(units);
    expect(await type('systemctl status')).toMatch(/^\^\[\[0;1;3[12]m●\^\[\[0m Server1\n {4}State: \^\[\[0;1;3[12]m(running|degraded)\^\[\[0m\n/);
  });

  it('a failed unit is marked by a red circle', async () => {
    await type("printf '[Service]\\nExecStart=/bin/false\\n' > /etc/systemd/system/broken.service");
    await type('systemctl daemon-reload; systemctl start broken');
    await expect.poll(() => type('systemctl --failed'), { timeout: 10_000 }).toContain('1 loaded units listed.');
    const listed = await type('systemctl --failed');
    expect(listed).toMatch(/\^\[\[0;1;31m●\^\[\[0m\^\[\[0;1;31m \^\[\[0m\^\[\[0;1;31mbroken\.service\^\[\[0m/);
    expect(await type('systemctl status broken')).toContain('^[[0;1;31m(code=exited, status=1/FAILURE)^[[0m');
  });

  it('journalctl paints by priority and highlights what --grep matched', async () => {
    await type('logger -t app -p user.err boum; logger -t app -p user.warning gare; logger -t app -p user.info calme; logger -t app -p user.debug detail');
    const shown = await type('journalctl -t app');
    expect(shown).toMatch(/app\[\d+\]: \^\[\[0;1;31mboum\^\[\[0m/);
    expect(shown).toMatch(/app\[\d+\]: \^\[\[0;1;38;5;185mgare\^\[\[0m/);
    expect(shown).toMatch(/app\[\d+\]: calme(\n|$)/);
    expect(shown).toMatch(/app\[\d+\]: \^\[\[0;38;5;245mdetail\^\[\[0m/);
    expect(await type('journalctl -t app --grep=ou')).toContain('^[[0;1;31mb^[[0;1;39mou^[[0;1;31mm^[[0m');
  });

  it('dmesg paints the time and the subsystem, and --color decides', async () => {
    expect(await type('dmesg')).toMatch(/\^\[\[32m\[ +\d+\.\d{6}\] \^\[\[0m\^\[\[33m[^^\n]+\^\[\[0m: /);
    expect(await type('dmesg --color=never')).not.toContain('^[');
    expect(await type('dmesg --color=always | head -1')).toContain('^[[32m[');
  });

  it('apt list and apt search paint the package name', async () => {
    expect(await type('apt list --installed')).toMatch(/\n\^\[\[32macl\^\[\[0m\/jammy/);
    expect(await type('apt search nginx')).toMatch(/\n\^\[\[32mnginx\^\[\[0m\//);
  });

  it('loginctl underlines its heading', async () => {
    expect((await type('loginctl')).split('\n')[0]).toContain('^[[0;4mSESSION');
  });

  it('nothing is coloured in a pipe, in a file or for a captured command', async () => {
    for (const line of ['ls -l', 'diff --color one two', 'systemctl list-units', 'systemctl list-unit-files', 'journalctl -n 50', 'dmesg', 'apt list', 'loginctl']) {
      expect(await type(`${line} | cat`), line).not.toContain('^[');
      expect(await type(`x=$(${line}); echo "$x"`), line).not.toContain('^[');
      expect(await type(`${line} > /tmp/out; cat /tmp/out`), line).not.toContain('^[');
      expect(await machine.executeCommand(line), line).not.toContain('\x1b');
    }
  });

  it('the root prompt and sudo ls stay plain, as on Ubuntu', async () => {
    expect(await type('echo "$PS1"')).not.toContain('01;32m');
    expect(await type('sudo ls -d /work')).toBe('/work');
  });
});

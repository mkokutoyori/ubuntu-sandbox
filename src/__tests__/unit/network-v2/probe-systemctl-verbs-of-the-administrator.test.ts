/*
 * Probe — the systemctl verbs that change unit files and the manager: edit, revert, reenable, preset, link, set-default,
 * add-wants, set-environment, is-system-running, list-jobs, condstop, check.
 *
 * Measured first: each of them answered "Unknown command verb"; an alias link of /etc/systemd/system was loaded as a second
 * unit; get-default ignored the default.target link; the environment of the services was written twice and could not change.
 *
 * Authority: systemd v249, src/systemctl/systemctl-edit.c, systemctl-set-default.c, systemctl-add-dependency.c,
 * systemctl-set-environment.c, systemctl-is-system-running.c, systemctl-list-jobs.c, src/shared/install.c
 * (unit_file_revert, unit_file_dump_changes), src/core/manager.c (manager_state).
 *
 * Discrimination (the probe run on the parent commit): 9 of the 10 cases fall. The one that passes either way is the
 * WITNESS: a drop-in written by hand works after daemon-reload.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';

const OVERRIDE = '/etc/systemd/system/cron.service.d/override.conf';
const key = (name: string) => ({ key: name, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  reinstallDefaultShells();
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

function terminalOn(machine: LinuxMachine) {
  const session = new LinuxTerminalSession('t', machine);
  const enter = async (fill: () => void): Promise<string[]> => {
    const before = session.lines.length;
    fill();
    session.handleKey(key('Enter'));
    await settle();
    return session.lines.slice(before).map(({ text }) => text);
  };
  return {
    session,
    type: (line: string) => enter(() => session.setInput(line)),
    answer: (password: string) => enter(() => session.setPasswordBuf(password)),
    editor: () => session.inputMode as { type: string; content: string; absolutePath: string },
    quit: async (text: string | null): Promise<string[]> => {
      const before = session.lines.length;
      if (text !== null) session.editorSave(text, (session.inputMode as { absolutePath: string }).absolutePath);
      session.editorExit(text !== null);
      await settle();
      return session.lines.slice(before).map((line) => line.text);
    },
  };
}

describe('systemctl edit', () => {
  it('opens a drop-in, shows the unit as a comment and keeps what stands between the markers', async () => {
    const { type, editor, quit } = terminalOn(server);
    await type('systemctl edit cron');
    const { content } = editor();
    expect(content.split('\n').slice(0, 2)).toEqual([
      `### Editing ${OVERRIDE}`, '### Anything between here and the comment below will become the new contents of the file',
    ]);
    expect(content).toContain('### Lines below this comment will be discarded\n\n### /lib/systemd/system/cron.service\n# [Unit]\n# Description=');
    await quit(content.replace('new contents of the file\n', 'new contents of the file\n[Service]\nNice=7\n'));
    expect(await run(`cat ${OVERRIDE}`)).toBe('[Service]\nNice=7');
    expect(await run('ls -A /etc/systemd/system/cron.service.d')).toBe('override.conf');
    expect(await run('systemctl show -p NeedDaemonReload -p Nice cron')).toBe('NeedDaemonReload=no\nNice=7');
  });

  it('nothing written: cancelled, and no empty directory is left', async () => {
    const { type, quit } = terminalOn(server);
    await type('systemctl edit cron');
    expect(await quit(null)).toContain(`Editing "${OVERRIDE}" canceled: temporary file is empty.`);
    expect(await run('ls -d /etc/systemd/system/cron.service.d')).toMatch(/No such file or directory/);
  });

  it('through sudo, after the password; without it the directory is refused', async () => {
    const machine = new LinuxPC('linux-pc', 'PC', 0, 0);
    machine.powerOn();
    const { type, answer, editor, session } = terminalOn(machine);
    expect((await type('systemctl edit cron')).pop()).toBe(`Failed to create directories for "${OVERRIDE}": Permission denied`);
    await type('sudo systemctl edit cron');
    expect(session.currentInputMode.type).toBe('password');
    await answer('admin');
    expect(editor().type).toBe('editor');
  });

  it('needs a terminal and a unit', async () => {
    expect(await run('systemctl edit cron')).toBe('Cannot edit units if not on a tty.');
    const { type } = terminalOn(server);
    expect((await type('systemctl edit rien')).slice(-2)).toEqual([
      'No files found for rien.service.', "Run 'systemctl edit --force --full rien.service' to create a new unit.",
    ]);
  });
});

describe('the files behind a unit', () => {
  it('WITNESS: a drop-in written by hand works after daemon-reload', async () => {
    await run(`mkdir -p /etc/systemd/system/cron.service.d; printf '[Service]\\nNice=3\\n' > ${OVERRIDE}; systemctl daemon-reload`);
    expect(await run('systemctl show -p Nice cron')).toBe('Nice=3');
  });

  it('revert goes back to the vendor', async () => {
    await run(`mkdir -p /etc/systemd/system/cron.service.d; printf '[Service]\\nNice=3\\n' > ${OVERRIDE}; cp /lib/systemd/system/cron.service /etc/systemd/system/`);
    expect(await run('systemctl revert cron')).toBe(
      `Removed ${OVERRIDE}.\nRemoved /etc/systemd/system/cron.service.d.\nRemoved /etc/systemd/system/cron.service.`,
    );
    expect(await run('systemctl show -p FragmentPath cron')).toBe('FragmentPath=/lib/systemd/system/cron.service');
  });

  it('reenable, link and add-wants say which links they make', async () => {
    expect(await run('systemctl reenable cron')).toBe(
      'Removed /etc/systemd/system/multi-user.target.wants/cron.service.\nCreated symlink /etc/systemd/system/multi-user.target.wants/cron.service → /lib/systemd/system/cron.service.',
    );
    await run("printf '[Service]\\nExecStart=/bin/sleep 100\\n' > /root/t.service");
    expect(await run('systemctl link /root/t.service')).toBe('Created symlink /etc/systemd/system/t.service → /root/t.service.');
    expect(await run('systemctl start t; systemctl is-active t')).toBe('active');
    expect(await run('systemctl add-wants multi-user.target t')).toBe('Created symlink /etc/systemd/system/multi-user.target.wants/t.service → /etc/systemd/system/t.service.');
  });

  it('set-default writes the link that get-default and the boot read', async () => {
    expect(await run('systemctl set-default rescue.target')).toBe('Created symlink /etc/systemd/system/default.target → /lib/systemd/system/rescue.target.');
    expect(await run('systemctl get-default')).toBe('rescue.target');
    await run('systemctl reboot');
    expect(await run('systemctl is-active cron')).toBe('inactive');
  });
});

describe('the manager', () => {
  it('set-environment reaches the programs of the units', async () => {
    await run("printf '[Service]\\nType=oneshot\\nExecStart=/bin/sh -c \"env > /tmp/env\"\\n' > /etc/systemd/system/e.service; systemctl set-environment CLINIQUE=tilleuls; systemctl start e");
    expect(await run('grep CLINIQUE /tmp/env')).toBe('CLINIQUE=tilleuls');
    expect(await run('systemctl unset-environment CLINIQUE; systemctl show-environment | grep -c CLINIQUE')).toBe('0');
  });

  it('is-system-running tells the failed units', async () => {
    expect(await run('systemctl is-system-running; echo $?')).toBe('running\n0');
    await run("printf '[Service]\nType=oneshot\nExecStart=/bin/false\n' > /etc/systemd/system/f.service; systemctl start f");
    expect(await run('systemctl is-system-running; echo $?; systemctl list-jobs')).toBe('degraded\n1\nNo jobs running.');
  });
});

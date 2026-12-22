/**
 * Probe: `systemctl edit` opens an override, installs it and reloads the manager.
 *
 * Authority: systemd v249.11, src/systemctl/systemctl-edit.c (`edit`,
 * `find_paths_to_edit`, `create_edit_temp_file`, `trim_edit_markers`,
 * `run_editor`).
 *
 * Before the change the verb did not exist: `Unknown command verb edit.` and
 * no editor opened. All 14 cases fall on the parent commit but the WITNESS
 * (a unit started by hand runs with its own ExecStart).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

let server: LinuxServer | LinuxPC;
let session: LinuxTerminalSession;
const OVERRIDE = '/etc/systemd/system/w.service.d/override.conf';
const START = '### Anything between here and the comment below will become the new contents of the file';
const END = '### Lines below this comment will be discarded';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};
const enter = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
const run = (line: string): Promise<string> => server.executeCommand(line);
const type = async (line: string): Promise<void> => {
  session.setInput(line);
  session.handleKey(enter);
  await flush();
};
const editor = () => session.currentInputMode as { type: string; editorType: string; content: string; absolutePath: string };
const screen = (): string[] => session.lines.map((line) => line.text);
const saveAndQuit = async (content: string): Promise<void> => {
  session.editorSave(content, editor().absolutePath);
  session.editorExit(true);
  await flush();
};

const writeUnit = async (): Promise<void> => {
  await run("printf '[Unit]\\nDescription=Worker\\n\\n[Service]\\nExecStart=/usr/bin/sleep infinity\\n' | sudo tee /etc/systemd/system/w.service");
  await run('sudo systemctl daemon-reload');
};
const desktopTerminal = async (): Promise<LinuxTerminalSession> => {
  server = new LinuxPC('linux-pc', 'PC1');
  await writeUnit();
  return new LinuxTerminalSession('u', server);
};

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'S1');
  await writeUnit();
  session = new LinuxTerminalSession('t', server);
  await type('sudo -i');
});

describe('systemctl edit', () => {
  it('WITNESS: the unit runs with its own ExecStart', async () => {
    await run('systemctl start w');
    expect(await run('systemctl show -p Description w')).toBe('Description=Worker');
    expect(await run('systemctl is-active w')).toBe('active');
  });

  it('opens nano on a temporary file beside the override, with the original unit in comments', async () => {
    await type('systemctl edit w');
    expect(editor().editorType).toBe('nano');
    expect(editor().absolutePath).toMatch(/^\/etc\/systemd\/system\/w\.service\.d\/\.#override\.conf[0-9a-f]{16}$/);
    expect(editor().content).toBe([
      `### Editing ${OVERRIDE}`, START, '', '', '', END, '', '### /etc/systemd/system/w.service',
      '# [Unit]', '# Description=Worker', '# ', '# [Service]', '# ExecStart=/usr/bin/sleep infinity',
    ].join('\n'));
  });

  it('installs what is between the markers and reloads the manager', async () => {
    await type('systemctl edit w');
    await saveAndQuit(editor().content.replace(`${START}\n\n`, `${START}\n\n[Unit]\nDescription=Overridden\n`));
    expect(await run(`cat ${OVERRIDE}`)).toBe('[Unit]\nDescription=Overridden');
    expect(await run('systemctl show -p Description w')).toBe('Description=Overridden');
    expect(await run('ls -A /etc/systemd/system/w.service.d')).toBe('override.conf');
  });

  it('edits the existing override again, without quoting it in the comments', async () => {
    await run(`mkdir -p ${OVERRIDE.replace('/override.conf', '')}; printf '[Unit]\\nDescription=Kept\\n' > ${OVERRIDE}; systemctl daemon-reload`);
    await type('systemctl edit w');
    expect(editor().content).toContain(`${START}\n\n[Unit]\nDescription=Kept\n\n${END}\n\n### /etc/systemd/system/w.service\n`);
    expect(editor().content).not.toContain(`### ${OVERRIDE}\n#`);
  });

  it('an override left empty is cancelled and its directory removed', async () => {
    await type('systemctl edit w');
    session.editorExit(false);
    await flush();
    expect(screen()).toContain(`Editing "${OVERRIDE}" canceled: temporary file is empty.`);
    expect(await run('ls -d /etc/systemd/system/w.service.d')).toContain('No such file or directory');
  });

  it('--full copies the packaged unit under /etc', async () => {
    await type('systemctl edit --full ssh');
    expect(editor().absolutePath).toMatch(/^\/etc\/systemd\/system\/\.#ssh\.service[0-9a-f]{16}$/);
    expect(editor().content).toContain('[Service]');
    await saveAndQuit(editor().content.replace(/^Description=.*$/m, 'Description=My SSH'));
    expect(await run('systemctl show -p Description ssh')).toBe('Description=My SSH');
    expect(await run('ls /etc/systemd/system/ssh.service')).toBe('/etc/systemd/system/ssh.service');
  });

  it('a unit that does not exist is refused, and --force --full creates it', async () => {
    await type('systemctl edit nosuch');
    expect(session.currentInputMode.type).toBe('normal');
    expect(screen()).toContain('No files found for nosuch.service.');
    expect(screen()).toContain("Run 'systemctl edit --force --full nosuch.service' to create a new unit.");
    await type('systemctl edit --force --full nosuch');
    expect(editor().content).toBe('');
    await saveAndQuit('[Service]\nExecStart=/usr/bin/sleep infinity\n');
    expect(await run('systemctl start nosuch; systemctl is-active nosuch')).toBe('active');
  });

  it('a masked unit is refused', async () => {
    await run('systemctl mask cron');
    await type('systemctl edit cron');
    expect(screen()).toContain('Cannot edit cron.service: unit is masked.');
  });

  it('--runtime writes under /run, and refuses when /etc would override it', async () => {
    await type('systemctl edit --runtime w');
    expect(editor().absolutePath).toMatch(/^\/run\/systemd\/system\/w\.service\.d\//);
    await saveAndQuit('[Unit]\nDescription=Until reboot\n');
    expect(await run('systemctl show -p Description w')).toBe('Description=Until reboot');
    await run(`mkdir -p ${OVERRIDE.replace('/override.conf', '')}; touch ${OVERRIDE}`);
    await type('systemctl edit --runtime w');
    expect(screen()).toContain(`Refusing to create "/run/systemd/system/w.service.d/override.conf" because it would be overridden by "${OVERRIDE}" anyway.`);
  });

  it('SYSTEMD_EDITOR wins over EDITOR and VISUAL', async () => {
    await type('export VISUAL=nano EDITOR=nano SYSTEMD_EDITOR=/usr/bin/vim');
    await type('systemctl edit w');
    expect(editor().editorType).toBe('vim');
  });

  it('an unprivileged user cannot create the directory', async () => {
    session = await desktopTerminal();
    await type('systemctl edit w');
    expect(screen()).toContain(`Failed to create directories for "${OVERRIDE}": Permission denied`);
  });

  it('sudo asks the password, then edits as root', async () => {
    session = await desktopTerminal();
    await type('sudo systemctl edit w');
    expect(session.currentInputMode.type).toBe('password');
    session.setPasswordBuf('admin');
    session.handleKey(enter);
    await flush();
    await saveAndQuit('[Unit]\nDescription=By sudo\n');
    expect(await run(`stat -c '%U %a' ${OVERRIDE}`)).toBe('root 644');
    expect(await run('systemctl show -p Description w')).toBe('Description=By sudo');
    expect(await run('id -un')).toBe('user');
  });

  it('an editor that is a program runs on the temporary file', async () => {
    await run(`printf '#!/bin/sh\\nprintf "[Unit]\\\\nDescription=Scripted\\\\n" > "$1"\\n' > /usr/local/bin/ed.sh; chmod +x /usr/local/bin/ed.sh`);
    await type('SYSTEMD_EDITOR=/usr/local/bin/ed.sh systemctl edit w');
    expect(await run('systemctl show -p Description w')).toBe('Description=Scripted');
  });

  it('no unit named', async () => {
    await type('systemctl edit');
    expect(screen()).toContain('Too few arguments.');
  });
});

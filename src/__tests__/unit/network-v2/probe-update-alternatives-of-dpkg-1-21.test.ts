/**
 * update-alternatives and the link groups of the Ubuntu 22.04 image.
 *
 * Measured before the change on a new `linux-server`: `update-alternatives` was `command not found`, /var/lib/dpkg/alternatives
 * did not exist, /usr/bin/editor, pager, pico, view, ex, nawk, rsh, rlogin and rcp were absent, and a link to a shipped
 * program (`ln -s /usr/bin/less /usr/bin/pager`) opened as an empty shell script instead of running the program.
 *
 * Sources: dpkg 1.21.1 utils/update-alternatives.c; the postinst and prerm of the jammy packages gawk, nano, less, vim,
 * vim-tiny, util-linux, netcat-openbsd, ncat, inetutils-telnet, iptables, debianutils and openssh-client for the names, links and
 * priorities; the listing of the 22.04 cloud image for the links. Not registered: the translated manual pages, which the
 * simulated machine does not carry, and the iptables-legacy programs, whose separate tables are not modelled.
 *
 * 14 of the 15 cases fall on the parent commit. The one that passes either way is the WITNESS: /usr/bin/vi already led to
 * vim.basic through /etc/alternatives.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { MACAddress, resetCounters } from '@/network/core/types';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const linesOf = async (command: string): Promise<string[]> => (await run(command)).trimEnd().split('\n');

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  server = new LinuxServer('linux-server', 'S1', 0, 0);
});

describe('the groups of the image', () => {
  it('WITNESS: vi is an alternative served by vim.basic', async () => {
    expect(await linesOf('readlink /usr/bin/vi; readlink /etc/alternatives/vi')).toEqual(['/etc/alternatives/vi', '/usr/bin/vim.basic']);
  });

  it('--display shows the group as the program does', async () => {
    expect(await linesOf('update-alternatives --display editor')).toEqual([
      'editor - auto mode', '  link best version is /bin/nano', '  link currently points to /bin/nano', '  link editor is /usr/bin/editor',
      '  slave editor.1.gz is /usr/share/man/man1/editor.1.gz',
      '/bin/nano - priority 40', '  slave editor.1.gz: /usr/share/man/man1/nano.1.gz',
      '/usr/bin/vim.basic - priority 30', '  slave editor.1.gz: /usr/share/man/man1/vim.1.gz',
      '/usr/bin/vim.tiny - priority 15', '  slave editor.1.gz: /usr/share/man/man1/vim.1.gz',
    ]);
  });

  it('--query, --list and --get-selections read the same file', async () => {
    expect((await linesOf('update-alternatives --query pager')).slice(0, 6)).toEqual([
      'Name: pager', 'Link: /usr/bin/pager', 'Slaves:', ' pager.1.gz /usr/share/man/man1/pager.1.gz', 'Status: auto', 'Best: /usr/bin/less',
    ]);
    expect(await linesOf('update-alternatives --list pager')).toEqual(['/bin/more', '/usr/bin/less']);
    expect(await run('update-alternatives --get-selections | grep ^awk')).toBe('awk                            auto     /usr/bin/gawk');
    expect((await linesOf('cat /var/lib/dpkg/alternatives/pico'))).toEqual([
      'auto', '/usr/bin/pico', 'pico.1.gz', '/usr/share/man/man1/pico.1.gz', '', '/bin/nano', '10', '/usr/share/man/man1/nano.1.gz',
    ]);
  });

  it('a name that leads to a shipped program runs it', async () => {
    expect(await run("echo a b | nawk '{print $2}'")).toBe('b');
    expect(await run('ln -s /usr/bin/sort /usr/local/bin/order; printf "2\\n1\\n" | order')).toBe('1\n2');
  });
});

describe('changing a choice', () => {
  it('--set goes to manual mode, --auto comes back, and the log keeps both', async () => {
    expect(await run('update-alternatives --set editor /usr/bin/vim.basic')).toBe(
      'update-alternatives: using /usr/bin/vim.basic to provide /usr/bin/editor (editor) in manual mode');
    expect(await run('readlink -f /usr/bin/editor /usr/share/man/man1/editor.1.gz')).toBe('/usr/bin/vim.basic\n/usr/share/man/man1/vim.1.gz');
    expect(await run('update-alternatives --auto editor')).toBe('update-alternatives: using /bin/nano to provide /usr/bin/editor (editor) in auto mode');
    const log = (await linesOf('cut -d" " -f4- /var/log/alternatives.log'));
    expect(log).toContain('run with --set editor /usr/bin/vim.basic');
    expect(log).toContain('status of link group /usr/bin/editor set to manual');
    expect(log).toContain('link group editor updated to point to /bin/nano');
  });

  it('--config prints the table and reads the answer', async () => {
    const asked = await linesOf('echo 3 | update-alternatives --config editor');
    expect(asked.slice(0, 5)).toEqual([
      'There are 3 choices for the alternative editor (providing /usr/bin/editor).', '',
      '  Selection    Path                Priority   Status', '------------------------------------------------------------',
      '* 0            /bin/nano            40        auto mode',
    ]);
    expect(asked.at(-1)).toBe('Press <enter> to keep the current choice[*], or type selection number: '
      + 'update-alternatives: using /usr/bin/vim.tiny to provide /usr/bin/editor (editor) in manual mode');
    expect(await linesOf('update-alternatives --config which')).toEqual([
      'There is only one alternative in link group which (providing /usr/bin/which): /usr/bin/which.debianutils', 'Nothing to configure.',
    ]);
  });

  it('--install follows the highest priority, --remove falls back, the last one leaves nothing', async () => {
    await run("for v in 1 2; do printf '#!/bin/sh\\necho v%s\\n' $v > /opt/t$v; chmod +x /opt/t$v; done");
    await run('update-alternatives --install /usr/local/bin/tool tool /opt/t1 10; update-alternatives --install /usr/local/bin/tool tool /opt/t2 20');
    expect(await run('tool')).toBe('v2');
    expect(await run('update-alternatives --set tool /opt/t1 > /dev/null; tool')).toBe('v1');
    expect(await linesOf('update-alternatives --remove tool /opt/t1')).toEqual([
      'update-alternatives: removing manually selected alternative - switching tool to auto mode',
      'update-alternatives: using /opt/t2 to provide /usr/local/bin/tool (tool) in auto mode',
    ]);
    await run('update-alternatives --remove-all tool');
    expect(await run('ls /usr/local/bin/tool /etc/alternatives/tool /var/lib/dpkg/alternatives/tool 2>/dev/null; echo $?')).toBe('2');
  });

  it('repairs a broken group and notices a link moved by hand', async () => {
    await run('rm /usr/bin/pager');
    expect((await linesOf('update-alternatives --auto pager'))[0]).toBe(
      'update-alternatives: warning: forcing reinstallation of alternative /usr/bin/less because link group pager is broken');
    expect(await run('readlink /usr/bin/pager')).toBe('/etc/alternatives/pager');
    await run('ln -sf /bin/cat /etc/alternatives/pager');
    expect((await linesOf('update-alternatives --install /usr/bin/pager pager /usr/bin/head 1'))[0]).toBe(
      'update-alternatives: warning: /etc/alternatives/pager has been changed (manually or by a script); switching to manual updates only');
  });

  it('--set-selections reads name, status and choice', async () => {
    expect(await linesOf('printf "editor manual /usr/bin/vim.tiny\\nnothing auto /x\\n" | update-alternatives --set-selections')).toEqual([
      'update-alternatives: selecting alternative editor as choice /usr/bin/vim.tiny',
      'update-alternatives: using /usr/bin/vim.tiny to provide /usr/bin/editor (editor) in manual mode',
      'update-alternatives: skip unknown alternative nothing',
    ]);
  });
});

describe('on a terminal', () => {
  const press = async (session: LinuxTerminalSession, write: () => void): Promise<string> => {
    const before = session.lines.length;
    write();
    session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await new Promise((resolve) => setTimeout(resolve, 300));
    return session.lines.slice(before).map((line) => line.text).join('\n');
  };

  beforeEach(() => { reinstallDefaultShells(); });

  it('--config asks and waits for the answer', async () => {
    const session = new LinuxTerminalSession('t', server);
    const asked = await press(session, () => session.setInput('update-alternatives --config editor'));
    expect(asked).toContain('\n  2            /usr/bin/vim.basic   30        manual mode');
    const told = await press(session, () => session.setInputBuf('2'));
    expect(told).toContain('update-alternatives: using /usr/bin/vim.basic to provide /usr/bin/editor (editor) in manual mode');
    expect(await run('readlink -f /usr/bin/editor')).toBe('/usr/bin/vim.basic');
  });

  it('editor opens the program the link leads to', async () => {
    const opened = async (): Promise<string> => {
      const session = new LinuxTerminalSession('t', server);
      await press(session, () => session.setInput('editor /tmp/note'));
      const mode = session.inputMode as { readonly type: string; readonly editorType?: string };
      return `${mode.type} ${mode.editorType}`;
    };
    expect(await opened()).toBe('editor nano');
    await run('update-alternatives --set editor /usr/bin/vim.basic');
    expect(await opened()).toMatch(/^editor vim?$/);
  });
});

describe('refusals', () => {
  it('names what is wrong, with the exit status of dpkg', async () => {
    expect(await run('update-alternatives --set editor /bin/zz; echo $?')).toBe('update-alternatives: error: alternative /bin/zz for editor not registered; not setting\n2');
    expect(await run('update-alternatives --display zz; echo $?')).toBe('update-alternatives: error: no alternatives for zz\n2');
    expect(await run('update-alternatives --install /usr/bin/x vi /bin/cat 1 --slave /usr/bin/y nawk /bin/cat')).toBe(
      "update-alternatives: error: alternative nawk can't be slave of vi: it is a slave of awk");
    expect((await linesOf('update-alternatives --set editor'))[0]).toBe('update-alternatives: --set needs <name> <path>');
  });

  it('an ordinary user cannot move a link of /etc/alternatives', async () => {
    await run('useradd -m lea');
    expect(await run('su lea -c "update-alternatives --set editor /usr/bin/vim.tiny"')).toBe(
      "update-alternatives: using /usr/bin/vim.tiny to provide /usr/bin/editor (editor) in manual mode\nupdate-alternatives: error: error creating symbolic link '/etc/alternatives/editor.dpkg-tmp': Permission denied");
  });
});

describe('packages', () => {
  it('removing a package withdraws its choice, installing it registers it again', async () => {
    await run('apt-get remove -y nano');
    expect(await run('readlink -f /usr/bin/editor; ls /etc/alternatives/pico 2>/dev/null')).toBe('/usr/bin/vim.basic');
    await run('apt-get install -y nano');
    expect(await run('readlink -f /usr/bin/editor /usr/bin/pico')).toBe('/usr/bin/nano\n/usr/bin/nano');
  });

  it('nc stays while ncat can still provide it', async () => {
    await run('apt-get remove -y netcat-openbsd');
    expect(await run('readlink /etc/alternatives/nc')).toBe('/usr/bin/ncat');
  });
});

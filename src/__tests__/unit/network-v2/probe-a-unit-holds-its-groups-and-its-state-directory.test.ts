/*
 * What a systemd unit is given when it runs, measured while writing the chapter on confined services of the Linux book. Before:
 * SupplementaryGroups= and Group= were read by `systemd-analyze security` only; the state directory changed owner without its
 * contents, so a service moved from root to its own account could no longer write its file; `systemctl show -p Result` was empty;
 * and an account created while auditd watched /etc/passwd lost its private group, the account database being read again between the
 * writing of passwd and that of group.
 * Authority: systemd 249, src/core/execute.c (get_supplementary_groups, exec_context setup_exec_directory with
 * path_chown_recursive when the owner differs) and systemd.exec(5).
 * Before the change 5 of the 6 cases fail. Passing either way: User= alone (witness: the unit runs and the journal shows it).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function server(): Promise<LinuxServer> {
  const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
  srv.powerOn();
  await srv.executeCommand('groupadd veto; useradd --system --no-create-home rappels');
  return srv;
}

async function unit(srv: LinuxServer, lines: readonly string[]): Promise<void> {
  await srv.executeCommand(`printf '%s\\n' '[Service]' 'Type=oneshot' ${lines.map((line) => `'${line}'`).join(' ')} > /etc/systemd/system/essai.service`);
  await srv.executeCommand('systemctl daemon-reload; systemctl start essai');
}

const journal = (srv: LinuxServer): Promise<string> => srv.executeCommand('journalctl -u essai --no-pager');

describe('the credentials of a unit', () => {
  it('User= gives the groups of the account', async () => {
    const srv = await server();
    await unit(srv, ['User=rappels', 'ExecStart=/usr/bin/id']);
    expect(await journal(srv)).toMatch(/uid=998\(rappels\) gid=998\(rappels\) groups=998\(rappels\)$/m);
  });

  it('SupplementaryGroups= adds to them, and opens the files of that group', async () => {
    const srv = await server();
    await srv.executeCommand('echo ok > /srv/fichier; chgrp veto /srv/fichier; chmod 640 /srv/fichier');
    await unit(srv, ['User=rappels', 'SupplementaryGroups=veto', 'ExecStart=/usr/bin/id', 'ExecStart=/usr/bin/cat /srv/fichier']);
    const shown = await journal(srv);
    expect(shown).toMatch(/gid=998\(rappels\) groups=998\(rappels\),\d+\(veto\)$/m);
    expect(shown).toMatch(/cat\[\d+\]: ok$/m);
    expect(await srv.executeCommand('id')).toBe('uid=0(root) gid=0(root) groups=0(root)');
  });

  it('Group= replaces the main group', async () => {
    const srv = await server();
    await unit(srv, ['User=rappels', 'Group=veto', 'ExecStart=/usr/bin/id -gn']);
    expect(await journal(srv)).toMatch(/id\[\d+\]: veto$/m);
  });
});

describe('the state directory of a unit', () => {
  it('changes hands with what it holds when User= changes', async () => {
    const srv = await server();
    await unit(srv, ['StateDirectory=essai', 'ExecStart=/usr/bin/touch /var/lib/essai/liste']);
    expect(await srv.executeCommand('stat -c %U /var/lib/essai/liste')).toBe('root');
    await unit(srv, ['User=rappels', 'StateDirectory=essai', 'ExecStart=/usr/bin/touch /var/lib/essai/liste']);
    expect(await srv.executeCommand('stat -c %U:%G /var/lib/essai/liste')).toBe('rappels:rappels');
  });
});

describe('systemctl show', () => {
  it('names the result and the status of the last run', async () => {
    const srv = await server();
    await unit(srv, ['ProtectSystem=strict', 'ExecStart=/usr/bin/true']);
    expect(await srv.executeCommand('systemctl show -p Id,Result,ExecMainStatus,ProtectSystem essai')).toBe('Id=essai.service\nResult=success\nExecMainStatus=0\nProtectSystem=strict');
    await unit(srv, ['ExecStart=/usr/bin/false']);
    expect(await srv.executeCommand('systemctl show -p Result,ExecMainStatus essai')).toBe('Result=exit-code\nExecMainStatus=1');
  });
});

describe('an account created while something watches the account files', () => {
  it('keeps its private group', async () => {
    const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
    srv.powerOn();
    const { vfs, userMgr } = (srv as unknown as { executor: { vfs: { onChange(listener: (change: { path: string }) => void): () => void }; userMgr: { getUser(name: string): unknown } } }).executor;
    let consulted = 0;
    vfs.onChange(({ path }) => { if (path === '/etc/passwd' && userMgr.getUser('root') !== undefined) consulted += 1; });
    await srv.executeCommand('useradd --system --no-create-home rappels');
    expect(consulted).toBeGreaterThan(0);
    expect(await srv.executeCommand('id rappels')).toBe('uid=998(rappels) gid=998(rappels) groups=998(rappels)');
  });
});

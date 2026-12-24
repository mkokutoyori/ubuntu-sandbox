/*
 * Probe: `_EXE`, `/proc/<pid>/exe` and a process's `comm` are what the kernel records at exec, never the title a program gives itself.
 *
 * Measured on an Ubuntu 22.04 `LinuxServer` joined over SSH by a second server, before the fix:
 *   - every journal entry of the per-connection sshd carried `_EXE=sshd:`, the first word of its title `sshd: alice [priv]`, and
 *     `readlink /proc/<pid>/exe` of that process printed nothing;
 *   - `readlink /proc/1/exe` printed `/lib/systemd/systemd (deleted)`: the image ships neither `/usr/lib/systemd/systemd` nor the
 *     `/sbin/init` link of systemd-sysv;
 *   - the links were not canonical: `/sbin/auditd`, `/lib/systemd/systemd-logind`, where the merged-/usr image resolves them to
 *     `/usr/sbin/auditd`, `/usr/lib/systemd/systemd-logind`;
 *   - the login shell of an SSH session had `comm` `-bash`, where the console shell of the same machine already had `bash`.
 * Authorities, read at the tags the simulator announces:
 *   - Linux v5.15: fs/proc/base.c proc_exe_link returns exe_file->f_path, the file the exec opened (symlinks resolved), and
 *     fs/d_path.c appends ` (deleted)` once it is unlinked; kernel/fork.c dup_mm_exe_file gives a forked child its parent's exe_file,
 *     which is why every sshd child points at the master's `/usr/sbin/sshd` whatever setproctitle wrote; fs/exec.c:1357 sets comm
 *     from kbasename(bprm->filename), the path handed to execve (`/bin/bash`), not argv[0] (`-bash`).
 *   - systemd-stable v249.11: src/basic/process-util.c get_process_exe reads that link and strips ` (deleted)`;
 *     src/journal/journald-context.c stores it as `_EXE`.
 *   - rsyslog v8.2610.0: plugins/imuxsock/imuxsock.c readlink()s `/proc/%lu/exe` for the `_EXE` trusted property.
 *   - systemd-sysv_249.11-0ubuntu3 (archive.ubuntu.com): `./sbin/init -> /lib/systemd/systemd`.
 *
 * Discriminated with git stash on src/network: 7 of 9 cases fall before the fix. Pass either way: the WITNESS that the sshd master's
 * own `_EXE` is `/usr/sbin/sshd` (its title is its command line), and the WITNESS that the console shell's `comm` is `bash`.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

async function lab(): Promise<{ srv: LinuxServer; cli: LinuxServer }> {
  const srv = new LinuxServer('linux-server', 'SRV');
  const cli = new LinuxServer('linux-server', 'CLI');
  srv.powerOn();
  cli.powerOn();
  new Cable('c1').connect(srv.getPort('eth0')!, cli.getPort('eth0')!);
  const mask = new SubnetMask('255.255.255.0');
  srv.configureInterface('eth0', new IPAddress('10.0.0.1'), mask);
  cli.configureInterface('eth0', new IPAddress('10.0.0.2'), mask);
  await srv.executeCommand('sudo useradd -m -s /bin/bash alice');
  await srv.executeCommand('echo "alice:secret" | sudo chpasswd');
  return { srv, cli };
}

const run = async (machine: LinuxServer, command: string): Promise<string> => String(await machine.executeCommand(command));

function fieldsOf(verbose: string, pid: number, field: string): string[] {
  const values: string[] = [];
  for (const entry of verbose.split(/\n(?=\S)/)) {
    if (!entry.includes(`\n    _PID=${pid}\n`)) continue;
    const match = new RegExp(`\\n    ${field}=(.*)`).exec(entry);
    if (match !== null) values.push(match[1]);
  }
  return values;
}

async function sessionPids(srv: LinuxServer): Promise<{ master: number; child: number; shell: number }> {
  const rows = (await run(srv, 'ps -eo pid=,ppid=,comm=,args=')).split('\n').map((line) => line.trim().split(/\s+/));
  const master = Number(rows.find((row) => row[2] === 'sshd' && row[1] === '1')![0]);
  const child = Number(rows.find((row) => row[2] === 'sshd' && Number(row[1]) === master)![0]);
  const shell = Number(rows.find((row) => Number(row[1]) === child)![0]);
  return { master, child, shell };
}

describe('the executable of a Linux process is the kernel link', () => {
  it('WITNESS: the sshd master writes _EXE=/usr/sbin/sshd', async () => {
    const { srv } = await lab();
    const master = Number((await run(srv, 'pgrep -o -x sshd')).trim());
    const verbose = await run(srv, 'sudo journalctl -o verbose --no-pager');
    expect(fieldsOf(verbose, master, '_EXE')).toContain('/usr/sbin/sshd');
  });

  it('the per-connection sshd writes _EXE=/usr/sbin/sshd, not the first word of its title', async () => {
    const { srv, cli } = await lab();
    await cli.executeCommand('ssh -o StrictHostKeyChecking=no alice@10.0.0.1 "sleep 30"', 'secret\n');
    const { child } = await sessionPids(srv);
    const verbose = await run(srv, 'sudo journalctl -o verbose --no-pager');
    const exes = fieldsOf(verbose, child, '_EXE');
    expect(exes.length).toBeGreaterThan(0);
    expect(new Set(exes)).toEqual(new Set(['/usr/sbin/sshd']));
    expect(fieldsOf(verbose, child, '_CMDLINE')).toContain('sshd: alice [priv]');
  });

  it('/proc/<pid>/exe of the per-connection sshd is the master executable', async () => {
    const { srv, cli } = await lab();
    await cli.executeCommand('ssh -o StrictHostKeyChecking=no alice@10.0.0.1 "sleep 30"', 'secret\n');
    const { child } = await sessionPids(srv);
    expect((await run(srv, `sudo readlink /proc/${child}/exe`)).trim()).toBe('/usr/sbin/sshd');
  });

  it('/proc/1/exe is /usr/lib/systemd/systemd, present on disk, and /sbin/init is the systemd-sysv link', async () => {
    const { srv } = await lab();
    expect((await run(srv, 'sudo readlink /proc/1/exe')).trim()).toBe('/usr/lib/systemd/systemd');
    expect((await run(srv, 'readlink /sbin/init')).trim()).toBe('/lib/systemd/systemd');
    expect((await run(srv, 'readlink -f /sbin/init')).trim()).toBe('/usr/lib/systemd/systemd');
  });

  it('an exe link is canonical through the merged-/usr symlinks', async () => {
    const { srv } = await lab();
    const auditd = (await run(srv, 'pgrep -x auditd')).trim();
    const logind = (await run(srv, 'pgrep -x systemd-logind')).trim();
    expect((await run(srv, `sudo readlink /proc/${auditd}/exe`)).trim()).toBe('/usr/sbin/auditd');
    expect((await run(srv, `sudo readlink /proc/${logind}/exe`)).trim()).toBe('/usr/lib/systemd/systemd-logind');
  });

  it('journald stores the canonical _EXE of systemd-logind', async () => {
    const { srv, cli } = await lab();
    await cli.executeCommand('ssh -o StrictHostKeyChecking=no alice@10.0.0.1 "sleep 30"', 'secret\n');
    const logind = Number((await run(srv, 'pgrep -x systemd-logind')).trim());
    const verbose = await run(srv, 'sudo journalctl -o verbose --no-pager');
    const exes = fieldsOf(verbose, logind, '_EXE');
    expect(exes.length).toBeGreaterThan(0);
    expect(new Set(exes)).toEqual(new Set(['/usr/lib/systemd/systemd-logind']));
  });

  it('WITNESS: the console login shell has comm bash and args -bash', async () => {
    const { srv } = await lab();
    expect((await run(srv, 'ps -o comm= -p $$')).trim()).toBe('bash');
    expect((await run(srv, 'ps -o args= -p $$')).trim()).toBe('-bash');
  });

  it('the login shell of an SSH session has comm bash, args -bash and exe /usr/bin/bash, like the console one', async () => {
    const { srv, cli } = await lab();
    await cli.executeCommand('ssh -tt -o StrictHostKeyChecking=no alice@10.0.0.1 "sleep 30"', 'secret\n');
    const { shell } = await sessionPids(srv);
    expect((await run(srv, `ps -o comm= -p ${shell}`)).trim()).toBe('bash');
    expect((await run(srv, `ps -o args= -p ${shell}`)).trim()).toBe('-bash');
    expect((await run(srv, `sudo readlink /proc/${shell}/exe`)).trim()).toBe('/usr/bin/bash');
  });

  it('rsyslog imuxsock annotates the per-connection sshd with _EXE=/usr/sbin/sshd', async () => {
    const { srv, cli } = await lab();
    await run(srv, `sudo sed -i 's/^module(load="imuxsock")/module(load="imuxsock" SysSock.Annotate="on")/' /etc/rsyslog.conf`);
    await run(srv, 'sudo systemctl restart rsyslog');
    await cli.executeCommand('ssh -o StrictHostKeyChecking=no alice@10.0.0.1 "sleep 30"', 'secret\n');
    const accepted = (await run(srv, 'sudo cat /var/log/auth.log')).split('\n').find((line) => line.includes('Accepted password for alice'));
    expect(accepted).toBeDefined();
    expect(accepted).toContain(' _COMM=sshd _EXE=/usr/sbin/sshd _CMDLINE="sshd: alice [priv]"]');
  });
});

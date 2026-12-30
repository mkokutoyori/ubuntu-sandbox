/*
 * systemd-escape, systemd-path, systemd-detect-virt, systemd-cgls and systemd-cat, which the systemd package ships and the machine lacked
 * (`command not found`). Ported from systemd v249: src/escape/escape.c, src/basic/unit-name.c, src/path/path.c, src/libsystemd/sd-path/sd-path.c,
 * src/detect-virt/detect-virt.c, src/basic/virt.c, src/cgls/cgls.c, src/shared/cgroup-show.c, src/journal/cat.c; the build paths are those of
 * the Ubuntu 22.04 package (split /usr, /lib/systemd).
 * Discriminated on the parent commit: 12 of the 13 cases fall. Passes either way: the WITNESS that the unit, its control group and its
 * journal exist without these tools.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: the control group of ssh.service and its journal are there without the tools', async () => {
  expect(await run('systemctl show -p ControlGroup ssh')).toBe('ControlGroup=/system.slice/ssh.service');
  await run('logger -t essai bonjour');
  expect(await run('journalctl -t essai -o cat --no-pager')).toBe('bonjour');
});

describe('systemd-escape', () => {
  it('escapes strings byte by byte, and paths', async () => {
    expect(await run("systemd-escape 'a/b-c é'")).toBe('a-b\\x2dc\\x20\\xc3\\xa9');
    expect(await run('systemd-escape -p /dev/sda1 /home//x/')).toBe('dev-sda1 home-x');
    expect(await run("systemd-escape --template=foo@.service 'a b'")).toBe('foo@a\\x20b.service');
    expect(await run('systemd-escape --suffix=mount -p /srv/data')).toBe('srv-data.mount');
  });

  it('unescapes, mangles and extracts the instance', async () => {
    expect(await run("systemd-escape -u 'a-b\\x2dc'")).toBe('a/b-c');
    expect(await run('systemd-escape -u --instance foo@bar-x.service')).toBe('bar/x');
    expect(await run("systemd-escape -m foo/bar 'x y'")).toBe('foo-bar.service x\\x20y.service');
  });

  it('refuses what escape.c refuses', async () => {
    expect(await run('systemd-escape; echo $?')).toBe('Not enough arguments.\n1');
    expect(await run('systemd-escape --suffix=zut a')).toBe('Invalid unit suffix type "zut".');
    expect(await run('systemd-escape -u -p -- ""')).toBe('Failed to unescape string: Invalid argument');
    expect(await run('systemd-escape -u --instance ssh.service')).toBe('Unit ssh.service is missing the instance name.');
  });
});

describe('systemd-detect-virt', () => {
  it('names the hypervisor, and says no container through its status', async () => {
    expect(await run('systemd-detect-virt; echo $?')).toBe('kvm\n0');
    expect(await run('systemd-detect-virt -c; echo $?')).toBe('none\n1');
    expect(await run('systemd-detect-virt -q -v; echo $?')).toBe('0');
    expect(await run('systemd-detect-virt vm')).toBe('systemd-detect-virt takes no arguments.');
  });

  it('agrees with hostnamectl and lists the 28 kinds of 249', async () => {
    expect(await run('hostnamectl | grep Virtualization')).toContain(await run('systemd-detect-virt'));
    const kinds = (await run('systemd-detect-virt --list')).split('\n');
    expect(kinds).toHaveLength(28);
    expect(kinds).not.toContain('google');
  });
});

describe('systemd-path', () => {
  it('answers from the environment and the home directory', async () => {
    expect(await run('systemd-path user-binaries --suffix=x')).toBe('/root/.local/bin/x');
    expect(await run('XDG_CONFIG_HOME=/srv/conf systemd-path user-configuration')).toBe('/srv/conf');
    expect(await run('systemd-path toto user-runtime; echo $?')).toBe('Path toto not known.\nFailed to query user-runtime: No such device or address\n1');
  });

  it('lists the unit path systemctl reads, and leaves out what is not set', async () => {
    const listing = await run('systemd-path');
    expect(listing).toMatch(/^systemd-search-system-unit: \/etc\/systemd\/system\.control:.*:\/lib\/systemd\/system:/m);
    expect(listing).not.toMatch(/^user-runtime:/m);
  });
});

describe('systemd-cgls', () => {
  it('shows a unit, a path and the whole tree from the same control groups as systemctl', async () => {
    const pid = (await run('systemctl show -p MainPID --value cron')).trim();
    expect(await run('systemd-cgls -u cron.service')).toBe(`Unit cron.service (/system.slice/cron.service):\n└─${pid} /usr/sbin/cron -f -P`);
    expect(await run('systemd-cgls /system.slice/cron.service')).toBe(`Control group /system.slice/cron.service:\n└─${pid} /usr/sbin/cron -f -P`);
    expect(await run('systemd-cgls')).toMatch(/^Control group \/:\n-\.slice\n├─init\.scope \n│ └─1 \/sbin\/init\n/);
  });

  it('hides kernel threads until -k, and refuses unknown groups and units', async () => {
    expect(await run('systemd-cgls')).not.toContain('kthreadd');
    expect(await run('systemd-cgls -k')).toContain('kthreadd');
    expect(await run('systemd-cgls -u zut.service; echo $?')).toBe('Unit zut.service not found.\nFailed to list cgroup tree: No such file or directory\n1');
    expect(await run('systemd-cgls foo.bar')).toBe('Failed to split argument foo.bar: Invalid argument\nFailed to list cgroup tree: Invalid argument');
  });
});

describe('systemd-cat', () => {
  const fields = (tag: string): Promise<string> => run(`journalctl -t ${tag} -o verbose --output-fields=PRIORITY,_COMM,_TRANSPORT,MESSAGE --no-pager | grep -v '^[A-Z]' | sort`);

  it('journals what it reads through a stdout stream, as cat', async () => {
    expect(await run('echo bonjour | systemd-cat -t tuyau -p warning')).toBe('');
    expect(await fields('tuyau')).toBe('    MESSAGE=bonjour\n    PRIORITY=4\n    _COMM=cat\n    _TRANSPORT=stdout');
  });

  it('journals a command, its level prefixes and its standard error', async () => {
    await run('systemd-cat -t deux --stderr-priority=err sh -c \'echo "<2>grave"; echo norm; echo bad >&2\'');
    expect(await run('journalctl -t deux -p err -o cat --no-pager')).toBe('grave\nbad');
    expect(await run('journalctl -t deux -o cat --no-pager')).toBe('grave\nnorm\nbad');
    await run('systemd-cat -t reseau ip -br addr show lo');
    expect(await run('journalctl -t reseau -o cat --no-pager')).toMatch(/^lo +UNKNOWN +127\.0\.0\.1\/8/);
  });

  it('gives back the status of the command, or says why it did not run', async () => {
    expect(await run('systemd-cat false; echo $?')).toBe('1');
    expect(await run('systemd-cat zut; echo $?')).toBe('Failed to execute process: No such file or directory\n1');
    expect(await run('systemd-cat -p zut ls')).toBe('Failed to parse priority value.');
  });
});

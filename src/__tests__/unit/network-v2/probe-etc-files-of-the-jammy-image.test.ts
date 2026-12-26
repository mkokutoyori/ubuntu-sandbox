/**
 * MEASURED: about ninety files that the Ubuntu 22.04 server image has under /etc were absent
 * (hosts.allow, inputrc, modules, modprobe.d, iproute2, dpkg.cfg, wgetrc, vimrc, nftables.conf,
 * the logrotate rules of dpkg, apt and unattended-upgrades...), /etc/hosts had one IPv6 line of
 * six, and `ip` knew the names of the routing tables without /etc/iproute2/rt_tables, so a named
 * table was read as the main one by `ip route`.
 * AUTHORITY: each file comes from its .deb of jammy (or from the postinst that writes it: libwrap0
 * for hosts.allow and hosts.deny, readline-common for inputrc); every size equals the one in the
 * listing of the cloud image, /etc/hosts and /etc/modules included. iproute2 5.15 lib/rt_names.c
 * and ip/iproute.c for the table names.
 * DISCRIMINATION: all the cases fall before, the WITNESS excepted.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const machine = (): ((line: string) => Promise<string>) => {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  return async (line) => (await server.executeCommand(line)).trimEnd();
};

describe('/etc of the jammy server image', () => {
  it('WITNESS: the files already shipped are there', async () => {
    expect(await machine()('ls /etc/passwd /etc/hosts')).toBe('/etc/hosts  /etc/passwd');
  });

  it('has the files of the packages, at the size of the image', async () => {
    const run = machine();
    const sizes: Readonly<Record<string, number>> = {
      '/etc/hosts.allow': 411, '/etc/hosts.deny': 711, '/etc/inputrc': 1748, '/etc/modules': 195, '/etc/mke2fs.conf': 744, '/etc/dpkg/dpkg.cfg': 446,
      '/etc/modprobe.d/blacklist.conf': 1518, '/etc/iproute2/rt_tables': 87, '/etc/wgetrc': 4942, '/etc/vim/vimrc': 2266, '/etc/nftables.conf': 228,
      '/etc/dhcp/dhclient.conf': 1735, '/etc/manpath.config': 5217, '/etc/systemd/logind.conf': 1374, '/etc/ld.so.conf': 34, '/etc/logrotate.d/dpkg': 112,
    };
    expect(await run(`stat -c '%s %n' ${Object.keys(sizes).join(' ')}`)).toBe(Object.entries(sizes).map(([path, size]) => `${size} ${path}`).join('\n'));
    expect(await run('stat -c "%a %n" /etc/ufw/before.init; readlink /etc/modules-load.d/modules.conf; head -1 /etc/modules-load.d/modules.conf')).toBe(
      '640 /etc/ufw/before.init\n../modules\n# /etc/modules: kernel modules to load at boot time.');
  });

  it('dpkg names their package, and no package for the ones a postinst writes', async () => {
    const run = machine();
    expect(await run('dpkg -S /etc/iproute2/rt_tables /etc/wgetrc /etc/logrotate.d/apt')).toBe('iproute2: /etc/iproute2/rt_tables\nwget: /etc/wgetrc\napt: /etc/logrotate.d/apt');
    expect(await run('dpkg -S /etc/inputrc 2>&1')).toBe('dpkg-query: no path found matching pattern /etc/inputrc');
  });

  it('/etc/hosts ends with the IPv6 lines of the installer', async () => {
    const run = machine();
    expect(await run('tail -7 /etc/hosts | tr "\\t" " "')).toBe([
      '# The following lines are desirable for IPv6 capable hosts', '::1 ip6-localhost ip6-loopback', 'fe00::0 ip6-localnet', 'ff00::0 ip6-mcastprefix',
      'ff02::1 ip6-allnodes', 'ff02::2 ip6-allrouters', 'ff02::3 ip6-allhosts'].join('\n'));
    expect(await run('getent hosts ip6-loopback')).toMatch(/^::1 +ip6-localhost ip6-loopback$/);
  });

  it('logrotate reads the rules of dpkg and apt', async () => {
    const run = machine();
    await run('echo x > /var/log/dpkg.log; logrotate -f /etc/logrotate.conf');
    expect(await run('ls /var/log/dpkg.log.1')).toBe('/var/log/dpkg.log.1');
  });
});

describe('the names of the routing tables', () => {
  it('come from rt_tables and rt_tables.d/*.conf', async () => {
    const run = machine();
    await run("ip link set eth0 up; ip addr add 10.0.0.1/24 dev eth0; echo '100 invites' >> /etc/iproute2/rt_tables; echo '0x65 travaux' > /etc/iproute2/rt_tables.d/b.conf");
    await run('ip route add 192.0.2.0/24 via 10.0.0.254 table invites; ip rule add from 10.0.0.9 lookup invites; ip rule add from 10.0.0.8 table 101');
    expect(await run('ip route show table 100; ip route show table invites')).toBe('192.0.2.0/24 via 10.0.0.254 dev eth0\n192.0.2.0/24 via 10.0.0.254 dev eth0');
    expect(await run('ip rule | grep 10.0.0')).toMatch(/from 10\.0\.0\.8 lookup travaux[\s\S]*from 10\.0\.0\.9 lookup invites|from 10\.0\.0\.9 lookup invites[\s\S]*from 10\.0\.0\.8 lookup travaux/);
    expect(await run('ip route')).not.toContain('192.0.2.0');
  });

  it('an unknown name is refused', async () => {
    const run = machine();
    expect(await run('ip route add 192.0.2.0/24 dev eth0 table nulle 2>&1')).toBe('Error: argument "nulle" is wrong: "table" value is invalid');
    expect(await run('ip rule add from 10.0.0.9 table nulle 2>&1')).toBe('Error: argument "nulle" is wrong: invalid table ID');
  });
});

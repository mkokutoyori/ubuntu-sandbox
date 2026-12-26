/**
 * Probe — systemd-modules-load.service and systemd-sysctl.service run at boot, and modprobe obeys /etc/modprobe.d.
 *
 * Measured before: neither unit existed (`Unit systemd-sysctl.service could not be found.`), the sysctl.d files were applied by a
 * function of the boot that no unit could mask or restart, /etc/modules-load.d was read by nobody, `modprobe` ignored
 * /etc/modprobe.d (install, blacklist, alias, options, softdep) and every option but -r, `rmmod`, `insmod` and `kmod` were
 * `command not found`, `rmmod`ing the ext4 of the mounted disk succeeded, a loaded module survived a reboot, and a unit
 * masked by its package was not found.
 *
 * Authority: systemd 249.11 (src/sysctl/sysctl.c, src/modules-load/modules-load.c, src/shared/module-util.c and the unit files and
 * links of the jammy package), kmod 29 (tools/modprobe.c, rmmod.c, insmod.c, log.c, libkmod/libkmod-config.c,
 * libkmod-module.c), Linux 5.15 (kernel/params.c, kernel/module.c).
 *
 * Discrimination: 10 of the 11 cases fall before the change. "a module of the image" passes either way (witness).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const CONFIGURATION = '../libkmod/libkmod-config.c:712 kmod_config_parse()';
const COMMAND = '../libkmod/libkmod-module.c:990 command_do()';

const machine = () => {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  return async (line: string) => (await server.executeCommand(line)).trimEnd();
};

describe('kernel modules and variables', () => {
  it('a module of the image is loaded, listed and unloaded', async () => {
    const sh = machine();
    expect(await sh('modprobe dummy; lsmod | grep -c ^dummy; modprobe -r dummy; lsmod | grep -c ^dummy')).toBe('1\n0');
  });

  it('both units ran at boot, under their own names and those of the SysV scripts', async () => {
    const sh = machine();
    expect(await sh('systemctl is-active systemd-sysctl systemd-modules-load procps kmod')).toBe('active\nactive\nactive\nactive');
    expect(await sh('systemctl show kmod -p Id')).toBe('Id=systemd-modules-load.service');
    expect(await sh('/etc/init.d/procps status')).toContain('systemd-sysctl.service - Apply Kernel Variables');
  });

  it('a variable of sysctl.d is applied by the unit, at a restart and at boot, and not once the unit is masked', async () => {
    const sh = machine();
    await sh("printf 'net.ipv4.ip_forward=1\\nnet/ipv4/conf/*/arp_ignore = 1\\n-net.ipv4.conf.all.arp_ignore\\nkernel.nosuch=2\\n' > /etc/sysctl.d/60-x.conf");
    await sh('systemctl restart systemd-sysctl');
    expect(await sh('sysctl -n net.ipv4.ip_forward net.ipv4.conf.eth0.arp_ignore net.ipv4.conf.all.arp_ignore')).toBe('1\n1\n0');
    expect(await sh('journalctl -t systemd-sysctl -o cat')).toBe("Couldn't write '2' to 'kernel/nosuch', ignoring: No such file or directory");
    await sh('sysctl -w net.ipv4.ip_forward=0');
    await sh('reboot');
    expect(await sh('sysctl -n net.ipv4.ip_forward')).toBe('1');
    await sh('systemctl mask systemd-sysctl; sysctl -w net.ipv4.ip_forward=0');
    await sh('reboot');
    expect(await sh('sysctl -n net.ipv4.ip_forward')).toBe('0');
  });

  it('systemd-sysctl keeps to its prefixes and fails on a refused value or a line without assignment', async () => {
    const sh = machine();
    await sh("printf 'net.ipv4.ip_forward=1\\nkernel.sysrq=1\\n' > /tmp/a.conf; printf 'kernel.sysrq\\n' > /tmp/b.conf");
    expect(await sh('/lib/systemd/systemd-sysctl --prefix=/net/ipv4 /tmp/a.conf; echo $?; sysctl -n net.ipv4.ip_forward kernel.sysrq')).toBe('0\n1\n176');
    expect(await sh('/lib/systemd/systemd-sysctl /tmp/b.conf 2>&1; echo $?')).toBe('/tmp/b.conf:1: Line is not an assignment, ignoring: kernel.sysrq\n1');
    expect(await sh('/lib/systemd/systemd-sysctl --cat-config x 2>&1')).toBe('Positional arguments are not allowed with --cat-config');
  });

  it('the modules of modules-load.d are loaded at boot, a missing one is reported and does not fail the unit', async () => {
    const sh = machine();
    await sh("printf 'dummy\\n# comment\\nzorglub\\n' > /etc/modules-load.d/lab.conf; modprobe bonding");
    await sh('reboot');
    expect(await sh('lsmod | grep -cE "^(dummy|bonding)"; systemctl is-active systemd-modules-load')).toBe('1\nactive');
    expect(await sh('journalctl -b -t systemd-modules-load -o cat')).toBe("Inserted module 'dummy'\nFailed to find module 'zorglub'");
  });

  it('install and blacklist of modprobe.d decide', async () => {
    const sh = machine();
    await sh("printf 'install dummy /bin/false\\nblacklist bonding\\nalias bond bonding\\nzorg x\\n' > /etc/modprobe.d/lab.conf");
    const complaint = `modprobe: ERROR: ${CONFIGURATION} /etc/modprobe.d/lab.conf line 4: ignoring bad line starting with 'zorg'`;
    expect(await sh('modprobe dummy 2>&1; echo $?')).toBe([
      complaint, `modprobe: ERROR: ${COMMAND} Error running install command '/bin/false' for module dummy: retcode 1`,
      "modprobe: ERROR: could not insert 'dummy': Invalid argument", '1',
    ].join('\n'));
    expect(await sh('modprobe -q -i dummy; modprobe -q bond; lsmod | grep -cE "^(dummy|bonding)"')).toBe('1');
    expect(await sh('modprobe -q bonding; lsmod | grep -c ^bonding')).toBe('1');
  });

  it('options and softdep of modprobe.d reach the insertion', async () => {
    const sh = machine();
    await sh("printf 'options bonding miimon=100\\nsoftdep bonding pre: dummy\\n' > /etc/modprobe.d/lab.conf");
    expect(await sh('modprobe -v bonding mode=1')).toBe([
      'insmod /lib/modules/5.15.0-130-generic/kernel/drivers/net/dummy.ko ',
      'insmod /lib/modules/5.15.0-130-generic/kernel/drivers/net/bonding/bonding.ko miimon=100 mode=1',
    ].join('\n'));
    expect(await sh("modprobe -c | grep -E 'bonding|^blacklist evbug'")).toBe('blacklist evbug\noptions bonding miimon=100\nsoftdep bonding pre: dummy');
  });

  it('a parameter is checked by the kernel', async () => {
    const sh = machine();
    expect(await sh('modprobe dummy numdummies=x 2>&1; echo $?')).toBe("modprobe: ERROR: could not insert 'dummy': Invalid argument\n1");
    expect(await sh('dmesg | tail -1')).toContain("dummy: `x' invalid for parameter `numdummies'");
    await sh('modprobe dummy zorg=1');
    expect(await sh('dmesg | tail -1')).toContain("dummy: unknown parameter 'zorg' ignored");
  });

  it('a module in use stays, and what nothing uses any more goes with the last user', async () => {
    const sh = machine();
    expect(await sh('rmmod ext4 2>&1; rmmod bridge 2>&1; rmmod zorg 2>&1')).toBe([
      'rmmod: ERROR: Module ext4 is in use', 'rmmod: ERROR: Module bridge is in use by: br_netfilter', 'rmmod: ERROR: Module zorg is not currently loaded',
    ].join('\n'));
    expect(await sh('modprobe -r ext4 2>&1; echo $?')).toBe('modprobe: FATAL: Module ext4 is in use.\n1');
    expect(await sh('modprobe -r br_netfilter; lsmod | grep -c ^bridge')).toBe('0');
    expect(await sh('modprobe -D br_netfilter | sed "s/.*kernel.net.//"')).toBe('llc/llc.ko \n802/stp.ko \nbridge/bridge.ko \nbridge/br_netfilter.ko');
  });

  it('insmod takes a file and does not resolve dependencies', async () => {
    const sh = machine();
    const directory = '/lib/modules/5.15.0-130-generic/kernel';
    expect(await sh(`insmod ${directory}/drivers/net/dummy.ko; lsmod | grep -c ^dummy`)).toBe('1');
    expect(await sh(`modprobe -r br_netfilter 8021q; insmod ${directory}/net/bridge/bridge.ko 2>&1`)).toBe(`insmod: ERROR: could not insert module ${directory}/net/bridge/bridge.ko: Unknown symbol in module`);
    expect(await sh('insmod /etc/hosts 2>&1')).toBe('insmod: ERROR: could not insert module /etc/hosts: Invalid module format');
  });

  it('a unit that its package masks is masked, not missing', async () => {
    const sh = machine();
    expect(await sh('systemctl is-enabled hwclock procps')).toBe('masked\nalias');
    expect(await sh('systemctl status rcS')).toContain('Loaded: masked (Reason: Unit rcS.service is masked.)');
    expect(await sh('systemctl start rcS 2>&1')).toBe('Failed to start rcS.service: Unit rcS.service is masked.');
  });
});

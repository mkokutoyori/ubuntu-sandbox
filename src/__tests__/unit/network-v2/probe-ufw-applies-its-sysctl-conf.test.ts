/**
 * Starting ufw applies the kernel settings of IPT_SYSCTL, as ufw 0.36.1 does: lib/ufw/ufw-init-functions, ufw_start, after
 * the chains are loaded: `if [ ! -z "$IPT_SYSCTL" ] && [ -s "$IPT_SYSCTL" ]; then sysctl -e -q -p $IPT_SYSCTL || true; fi`,
 * with IPT_SYSCTL=/etc/ufw/sysctl.conf in the /etc/default/ufw of the jammy package (ufw_0.36.1-4ubuntu0.1, read outside
 * the repository). That file sets net/ipv4/conf/{all,default}/accept_redirects=0 among others; -e ignores the keys the
 * kernel does not have, -q prints nothing.
 * Measured before the fix: after `ufw enable`, net.ipv4.conf.all.accept_redirects stayed 1; the sysctl.conf of ufw was
 * shipped and never read.
 * Discriminated with git stash on src/network: 3 of the 6 cases fall. Pass either way: the WITNESS that the image starts with
 * accept_redirects 1, the NON-REGRESSION that an empty IPT_SYSCTL applies nothing, and the WITNESS that ufw enable still
 * prints only its own line although the file names keys this kernel lacks.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const server = (): LinuxServer => new LinuxServer('linux-server', 'SRV');
const REDIRECTS = 'sysctl net.ipv4.conf.all.accept_redirects net.ipv4.conf.default.accept_redirects';

describe('ufw applies its sysctl.conf when it starts', () => {
  it('WITNESS: the image accepts ICMP redirects', async () => {
    expect(await server().executeCommand(REDIRECTS))
      .toBe('net.ipv4.conf.all.accept_redirects = 1\nnet.ipv4.conf.default.accept_redirects = 1');
  });

  it('ufw enable applies /etc/ufw/sysctl.conf', async () => {
    const machine = server();
    await machine.executeCommand('ufw --force enable');
    expect(await machine.executeCommand(REDIRECTS))
      .toBe('net.ipv4.conf.all.accept_redirects = 0\nnet.ipv4.conf.default.accept_redirects = 0');
  });

  it('ufw reload applies it again over a manual change', async () => {
    const machine = server();
    await machine.executeCommand('ufw --force enable');
    await machine.executeCommand('sysctl -w net.ipv4.conf.all.accept_redirects=1');
    await machine.executeCommand('ufw reload');
    expect(await machine.executeCommand('sysctl -n net.ipv4.conf.all.accept_redirects')).toBe('0');
  });

  it('the file named by IPT_SYSCTL is the one applied', async () => {
    const machine = server();
    await machine.executeCommand('printf "net.ipv4.conf.all.send_redirects=0\\n" > /etc/ufw/local-sysctl.conf');
    await machine.executeCommand('sed -i "s#^IPT_SYSCTL=.*#IPT_SYSCTL=/etc/ufw/local-sysctl.conf#" /etc/default/ufw');
    await machine.executeCommand('ufw --force enable');
    expect(await machine.executeCommand('sysctl -n net.ipv4.conf.all.send_redirects net.ipv4.conf.all.accept_redirects')).toBe('0\n1');
  });

  it('NON-REGRESSION: an empty IPT_SYSCTL applies nothing', async () => {
    const machine = server();
    await machine.executeCommand('sed -i "s#^IPT_SYSCTL=.*#IPT_SYSCTL=#" /etc/default/ufw');
    await machine.executeCommand('ufw --force enable');
    expect(await machine.executeCommand('sysctl -n net.ipv4.conf.all.accept_redirects')).toBe('1');
  });

  it('WITNESS: keys the kernel lacks are ignored without a word', async () => {
    expect(await server().executeCommand('ufw --force enable')).toBe('Firewall is active and enabled on system startup');
  });
});

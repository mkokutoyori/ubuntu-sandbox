/**
 * fail2ban's restart and actionstart, and two listing details of iptables 1.8.7, measured while writing chapter 16 of the Linux
 * security book (rules saved with fail2ban's chain, then a reboot).
 * AUTHORITY: fail2ban 0.11.2 server/jail.py restoreCurrentBans and server/banmanager.py addBanTicket (a restarted server starts with
 * empty fail and ban totals; each restored ban adds one to the ban total), server/action.py _start and action.d/iptables-multiport.conf
 * (actionstart runs on demand at the first ban, as one sh script whose three lines run whatever the first one answers: `-N` fails on a
 * chain netfilter-persistent already restored, `-A ... RETURN` and `-I INPUT ...` still run). iptables 1.8.7 extensions/libxt_multiport.c
 * (print_port names each port unless -n), iptables/nft-ipv6.c and xshared.c (an IPv6 rule prints three spaces in the opt column, and the
 * unspecified address as `::/0` under -n).
 * Discriminated with git stash on src/network: 5 of the 6 cases fall. Before: the fail and ban totals survived `systemctl restart
 * fail2ban`, the agent skipped actionstart when the chain existed, `iptables -L` printed `multiport dports 22`, and `ip6tables -L -n`
 * printed `0.0.0.0/0` with the IPv4 `--` option column. Passes either way: the WITNESS, a first ban on a clean ruleset installs one hook
 * and one RETURN.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const withFail2ban = async () => {
  const { a, b } = linuxPair();
  await b.executeCommand('sudo apt install -y fail2ban');
  await b.executeCommand("printf '[DEFAULT]\\nmaxretry = 2\\n' | sudo tee /etc/fail2ban/jail.local && sudo systemctl restart fail2ban");
  const attack = async (accounts: readonly string[]): Promise<void> => {
    for (const account of accounts) await a.executeCommand(`ssh -o BatchMode=yes -o StrictHostKeyChecking=no ${account}@10.0.0.2 true`);
  };
  return { b, attack };
};

const status = (lines: string): Record<string, string> =>
  Object.fromEntries([...lines.matchAll(/- ([A-Za-z ]+):\t(.*)$/gm)].map((match) => [match[1], match[2]]));

describe('a restarted fail2ban-server starts its totals again', () => {
  it('the failures counted before the restart are gone', async () => {
    const { b, attack } = await withFail2ban();
    await attack(['zed']);
    expect(status(await b.executeCommand('sudo fail2ban-client status sshd'))['Total failed']).toBe('1');
    await b.executeCommand('sudo systemctl restart fail2ban');
    const after = status(await b.executeCommand('sudo fail2ban-client status sshd'));
    expect([after['Currently failed'], after['Total failed']]).toEqual(['0', '0']);
  });

  it('a restored ban is the only ban the new process has counted', async () => {
    const { b, attack } = await withFail2ban();
    await attack(['zed', 'yan']);
    await b.executeCommand('sudo systemctl restart fail2ban');
    const after = status(await b.executeCommand('sudo fail2ban-client status sshd'));
    expect([after['Total failed'], after['Currently banned'], after['Total banned'], after['Banned IP list']]).toEqual(['0', '1', '1', '10.0.0.1']);
  });
});

describe('actionstart runs its three lines at the first ban', () => {
  it('WITNESS: on a clean ruleset the first ban installs one hook and one RETURN', async () => {
    const { b, attack } = await withFail2ban();
    await attack(['zed', 'yan']);
    const rules = (await b.executeCommand('sudo iptables -S')).split('\n');
    expect(rules.filter((rule) => rule === '-A INPUT -p tcp -m multiport --dports 22 -j f2b-sshd')).toHaveLength(1);
    expect(rules.filter((rule) => rule === '-A f2b-sshd -j RETURN')).toHaveLength(1);
  });

  it('on a chain restored before the first ban, -N fails and the hook and RETURN are added again', async () => {
    const { b, attack } = await withFail2ban();
    await b.executeCommand('sudo iptables -N f2b-sshd');
    await b.executeCommand('sudo iptables -A f2b-sshd -j RETURN');
    await b.executeCommand('sudo iptables -I INPUT -p tcp -m multiport --dports 22 -j f2b-sshd');
    await attack(['zed', 'yan']);
    const rules = (await b.executeCommand('sudo iptables -S')).split('\n');
    expect(rules.filter((rule) => rule === '-A INPUT -p tcp -m multiport --dports 22 -j f2b-sshd')).toHaveLength(2);
    expect(rules.filter((rule) => rule === '-A f2b-sshd -j RETURN')).toHaveLength(2);
    expect(rules).toContain('-A f2b-sshd -s 10.0.0.1/32 -j REJECT --reject-with icmp-port-unreachable');
  });
});

describe('two listing details of iptables 1.8.7', () => {
  it('multiport names its ports unless -n is given', async () => {
    const { b } = linuxPair();
    await b.executeCommand('sudo iptables -A INPUT -p tcp -m multiport --dports 22,80:81 -j ACCEPT');
    expect(await b.executeCommand('sudo iptables -L INPUT')).toMatch(/multiport dports ssh,http:81$/m);
    expect(await b.executeCommand('sudo iptables -L INPUT -n')).toMatch(/multiport dports 22,80:81$/m);
  });

  it('an IPv6 rule prints ::/0 and an empty option column', async () => {
    const { b } = linuxPair();
    await b.executeCommand('sudo ip6tables -A INPUT -p tcp --dport 80 -j ACCEPT');
    await b.executeCommand('sudo ip6tables -A INPUT -p ipv6-icmp -j ACCEPT');
    const lines = (await b.executeCommand('sudo ip6tables -L INPUT -n')).split('\n');
    expect(lines[2]).toBe('ACCEPT     tcp      ::/0                 ::/0                 tcp dpt:80');
    expect(lines[3]).toMatch(/^ACCEPT     ipv6-icmp    ::\/0 {17}::\/0/);
  });
});

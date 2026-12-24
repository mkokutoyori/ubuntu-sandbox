/**
 * iptables turns a service name into its port number when it parses the rule, as libxtables does (xtables_parse_port: a number, else
 * getservbyname against /etc/services through the machine's NSS), so the rule stores and prints the number and matches the packets of
 * that port. fail2ban's iptables-multiport action writes `--dports ssh`, which is how the gap was seen: the hook rule matched nothing
 * and a banned address kept reaching sshd.
 * AUTHORITY: iptables 1.8.7 (jammy), libxtables/xtables.c xtables_parse_port and extensions/libxt_multiport.c parse_multi_ports.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall. Passes either way: the WITNESS, a numeric --dport, which was
 * already stored and matched.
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

describe('iptables resolves service names at parse time', () => {
  it('WITNESS: a numeric --dport is stored as typed', async () => {
    const { b } = linuxPair();
    await b.executeCommand('sudo iptables -A INPUT -p tcp --dport 22 -j ACCEPT');
    expect(await b.executeCommand('sudo iptables -S INPUT')).toMatch(/^-A INPUT -p tcp -m tcp --dport 22 -j ACCEPT$/m);
  });

  it('--dport ssh is accepted and stored as 22', async () => {
    const { b } = linuxPair();
    expect(await b.executeCommand('sudo iptables -A INPUT -p tcp --dport ssh -j ACCEPT; echo "status $?"')).toMatch(/^status 0$/m);
    expect(await b.executeCommand('sudo iptables -S INPUT')).toMatch(/^-A INPUT -p tcp -m tcp --dport 22 -j ACCEPT$/m);
  });

  it('multiport --dports ssh,http is stored as 22,80 and matches the ssh port', async () => {
    const { a, b } = linuxPair();
    await b.executeCommand('sudo iptables -A INPUT -s 10.0.0.1 -p tcp -m multiport --dports ssh,http -j REJECT --reject-with icmp-port-unreachable');
    expect(await b.executeCommand('sudo iptables -S INPUT')).toMatch(/^-A INPUT -s 10\.0\.0\.1\/32 -p tcp -m multiport --dports 22,80 -j REJECT --reject-with icmp-port-unreachable$/m);
    expect(await a.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no user@10.0.0.2 true')).toMatch(/Connection refused/);
  });

  it('an unknown service name is refused', async () => {
    const { b } = linuxPair();
    const out = await b.executeCommand('sudo iptables -A INPUT -p tcp -m multiport --dports nosuchservice -j DROP; echo "status $?"');
    expect(out).toMatch(/invalid port\/service `nosuchservice' specified/);
    expect(out).not.toMatch(/^status 0$/m);
  });
});

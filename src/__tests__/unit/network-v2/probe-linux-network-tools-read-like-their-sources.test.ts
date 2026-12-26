/**
 * What the `network` corpus of probe-linux-coreutils-differential does not type, read in the sources of the versions the machine announces.
 * iptables 1.8.7 (iptables/xtables.c do_parse, xshared.c, nft.c nft_strerror and mnl_append_error, xtables-save.c, xtables-restore.c), nftables 1.0.2 (src/main.c),
 * net-tools 2.10 (arp.c, lib/inet_gr.c, lib/inet.c), bind 9.18.12 (bin/dig/dighost.c setup_system, nslookup.c), iputils 20211215 (ping.c), traceroute 2.1.0 (libsupp/clif.c),
 * Linux 5.15 (net/core/neighbour.c neigh_get_first for /proc/net/arp).
 * Replayed on the previous commit (2df14e25b): 22 of the 25 cases fall. The three that pass either way are the witnesses:
 * `the lab answers a ping`, `a rule typed in the usual order is stored` and `an unknown chain is refused`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

const TRY = "Try `iptables -h' or 'iptables --help' for more information.";
const BANNER = 'iptables v1.8.7 (nf_tables)';

let pc: LinuxPC;
const typed = async (...commands: string[]): Promise<string> => {
  let last = '';
  for (const command of commands) last = await pc.executeCommand(command);
  return last;
};

beforeEach(async () => {
  pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV1', 0, 0);
  new Cable('c1').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
  await server.executeCommand('sudo ip addr add 10.0.0.2/24 dev eth0');
  await server.executeCommand('sudo ip link set eth0 up');
  await typed('sudo ip addr add 10.0.0.1/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.0.0.2');
});

describe('iptables reads its command line as getopt does', () => {
  it('witness: a rule typed in the usual order is stored', async () => {
    expect(await typed('sudo iptables -A INPUT -p tcp --dport 22 -j ACCEPT', 'sudo iptables -S INPUT'))
      .toBe('-P INPUT ACCEPT\n-A INPUT -p tcp -m tcp --dport 22 -j ACCEPT');
  });

  it('the target may come first, its options and those of a module later, the command last', async () => {
    expect(await typed(
      'sudo iptables -j DNAT -m state -p tcp --to-destination 10.0.0.9:80 --state NEW --dport 80 -t nat -A PREROUTING', 'sudo iptables -t nat -S PREROUTING',
    )).toBe('-P PREROUTING ACCEPT\n-A PREROUTING -p tcp -m tcp --dport 80 -m state --state NEW -j DNAT --to-destination 10.0.0.9:80');
  });

  it('short options are grouped and glued, long ones abbreviated or given with =', async () => {
    await typed('sudo iptables -AINPUT -ptcp -jACCEPT');
    expect(await typed('sudo iptables -nL INPUT --line')).toMatch(/^Chain INPUT \(policy ACCEPT\)\nnum .*\n1 +ACCEPT +tcp /);
    expect(await typed('sudo iptables --list-rules=INPUT')).toContain('-A INPUT -p tcp -j ACCEPT');
  });

  it('a list of addresses makes one rule per address, host bits are cleared, a dotted mask becomes a length', async () => {
    expect(await typed('sudo iptables -A INPUT -s 10.1.2.3/255.255.255.0,192.168.7.7 -d 10/8 -j DROP', 'sudo iptables -S INPUT'))
      .toBe('-P INPUT ACCEPT\n-A INPUT -s 10.1.2.0/24 -d 10.0.0.0/8 -j DROP\n-A INPUT -s 192.168.7.7/32 -d 10.0.0.0/8 -j DROP');
  });

  it('a host name is resolved by the machine when the rule is typed', async () => {
    expect(await typed("echo '10.0.0.77 printer' | sudo tee -a /etc/hosts", 'sudo iptables -A INPUT -s printer -j DROP', 'sudo iptables -S INPUT 1'))
      .toBe('-A INPUT -s 10.0.0.77/32 -j DROP');
    expect(await typed('sudo iptables -A INPUT -s nosuch.invalid -j DROP')).toBe(`${BANNER}: host/network \`nosuch.invalid' not found\n${TRY}`);
  });

  it.each([
    ['iptables -A INPUT -A OUTPUT', 'Cannot use -A with -A\n'],
    ['iptables -L -j ACCEPT', "Illegal option `-j' with this command\n"],
    ['iptables -A INPUT -j ACCEPT -j DROP', 'multiple -j flags not allowed'],
    ['iptables -R INPUT', '-R requires a rule number'],
    ['iptables -I INPUT 0 -j DROP', "Invalid rule number `0'"],
    ['iptables -N ACCEPT', 'chain name may not clash with target name\n'],
    ['iptables ! -L', "unexpected '!' flag"],
    ['iptables -t nat -A PREROUTING -j DROP', '\nThe "nat" table is not intended for filtering, the use of DROP is therefore inhibited.\n\n'],
  ])('%s is refused before the kernel is asked, status 2', async (command, problem) => {
    expect(await typed(command)).toBe(`${BANNER}: ${problem}\n${TRY}`);
    expect(await typed(`${command} 2>/dev/null; echo $?`)).toBe('2');
  });
});

describe('what the kernel refuses carries the words and the status of nft.c', () => {
  it('witness: an unknown chain is refused', async () => {
    expect(await typed('sudo iptables -L nosuch')).toBe('iptables: No chain/target/match by that name.');
  });

  it('a jump to a missing chain, a chain still in use, a built-in chain, a bad policy, an index beyond the end', async () => {
    await typed('sudo iptables -N web', 'sudo iptables -A INPUT -j web');
    expect(await typed('sudo iptables -A INPUT -j nosuch; echo $?')).toBe(`${BANNER}:  RULE_APPEND failed (No such file or directory): rule in chain INPUT\n4`);
    expect(await typed('sudo iptables -X web; echo $?')).toBe(`${BANNER}:  CHAIN_USER_DEL failed (Device or resource busy): chain web\n4`);
    expect(await typed('sudo iptables -X INPUT')).toBe("iptables: Invalid argument. Run `dmesg' for more information.");
    expect(await typed('sudo iptables -P web DROP')).toBe('iptables: Bad built-in chain name.');
    expect(await typed('sudo iptables -I INPUT 5 -j ACCEPT; echo $?')).toBe('iptables: Index of insertion too big.\n1');
  });

  it('a failed restore leaves the table as it was', async () => {
    await typed('sudo iptables -A INPUT -s 10.0.0.9 -j DROP');
    expect(await typed("printf '*filter\\n-A INPUT -j ACCEPT\\n-A INPUT -p bogus\\nCOMMIT\\n' | sudo iptables-restore; echo $?"))
      .toBe("iptables-restore v1.8.7 (nf_tables): unknown protocol \"bogus\" specified\nError occurred at line: 3\nTry `iptables-restore -h' or 'iptables-restore --help' for more information.\n2");
    expect(await typed('sudo iptables -S INPUT')).toBe('-P INPUT ACCEPT\n-A INPUT -s 10.0.0.9/32 -j DROP');
  });

  it('iptables-restore reads the file it is given, tests it with -t, and a user is told at COMMIT', async () => {
    await typed("printf '*filter\\n:INPUT DROP [0:0]\\nCOMMIT\\n' > /tmp/rules");
    expect(await typed('iptables-restore /tmp/rules; echo $?'))
      .toBe('iptables-restore v1.8.7 (nf_tables): Could not fetch rule set generation id: Permission denied (you must be root)\n\n4');
    expect(await typed('sudo iptables-restore -t /tmp/rules', 'sudo iptables -S INPUT')).toBe('-P INPUT ACCEPT');
    expect(await typed('sudo iptables-restore /tmp/rules', 'sudo iptables -S INPUT')).toBe('-P INPUT DROP');
  });

  it('nft lists one table of the same ruleset and forgets it', async () => {
    await typed('sudo iptables -A INPUT -s 10.0.0.9 -j DROP', 'sudo iptables -t nat -A POSTROUTING -j MASQUERADE');
    expect(await typed('sudo nft list tables')).toBe('table ip filter\ntable ip nat');
    expect(await typed('sudo nft list table ip nat')).toMatch(/^table ip nat \{\n[\s\S]*masquerade/);
    expect(await typed('sudo nft list table ip mangle')).toBe('Error: No such file or directory\nlist table ip mangle\n              ^^^^^^');
    expect(await typed('sudo nft flush ruleset', 'sudo iptables -S')).toBe('-P INPUT ACCEPT\n-P FORWARD ACCEPT\n-P OUTPUT ACCEPT');
  });
});

describe('net-tools, ping, traceroute and the BIND clients', () => {
  it('witness: the lab answers a ping', async () => {
    expect(await typed('ping -c 1 10.0.0.2')).toContain('1 packets transmitted, 1 received, 0% packet loss');
  });

  it('arp shows a table, arp -a the BSD style, and a neighbour that never answered is incomplete in both and in /proc/net/arp', async () => {
    await typed('ping -c 1 10.0.0.2', 'ping -c 1 -W 1 10.0.0.99');
    expect(await typed('arp -n')).toMatch(/^Address +HWtype +HWaddress +Flags Mask +Iface\n10\.0\.0\.2 +ether +[0-9a-f:]{17} +C +eth0\n10\.0\.0\.99 +\(incomplete\) +eth0$/);
    expect(await typed('arp -an')).toMatch(/^\? \(10\.0\.0\.2\) at [0-9a-f:]{17} \[ether\] on eth0\n\? \(10\.0\.0\.99\) at <incomplete> on eth0$/);
    expect(await typed('grep 10.0.0.99 /proc/net/arp')).toMatch(/0x1 +0x0 +00:00:00:00:00:00 +\* +eth0$/);
  });

  it('route and netstat -r print one table, with the names of the machine unless -n is given', async () => {
    const heading = 'Kernel IP routing table\nDestination     Gateway         Genmask         Flags';
    expect(await typed('route')).toBe(`${heading} Metric Ref    Use Iface\ndefault         _gateway        0.0.0.0         UG    0      0        0 eth0\n10.0.0.0        0.0.0.0         255.255.255.0   U     0      0        0 eth0`);
    expect(await typed('netstat -r')).toBe(`${heading}   MSS Window  irtt Iface\ndefault         _gateway        0.0.0.0         UG        0 0          0 eth0\n10.0.0.0        0.0.0.0         255.255.255.0   U         0 0          0 eth0`);
    expect(await typed('netstat -rn')).toContain('\n0.0.0.0         10.0.0.2        0.0.0.0         UG        0 0          0 eth0');
  });

  it('ping refuses a literal of the other family by its name', async () => {
    expect(await typed('ping -4 -c 1 ::1')).toBe('ping: ::1: Address family for hostname not supported');
    expect(await typed('ping -6 -c 1 127.0.0.1')).toBe('ping: 127.0.0.1: Address family for hostname not supported');
  });

  it('traceroute names the argument an option lacks', async () => {
    expect(await typed('traceroute --sport')).toBe("Option `--sport' (argc 1) requires an argument: `--sport=num'");
    expect(await typed('traceroute -m 2>/dev/null; echo $?')).toBe('2');
  });

  it('without resolv.conf, dig and nslookup ask ::1 three times then 127.0.0.1 once', async () => {
    await typed('sudo rm /etc/resolv.conf');
    const attempts = ['::1', '::1', '::1', '127.0.0.1'].map((server) => `;; communications error to ${server}#53: connection refused`).join('\n');
    expect(await typed('nslookup www.example.com')).toBe(`${attempts}\n;; no servers could be reached`);
    expect(await typed('dig www.example.com')).toContain(attempts);
  });

  it('dig asks the second nameserver of resolv.conf when the first one refuses', async () => {
    await typed("sudo sh -c 'printf \"nameserver 10.0.0.2\\nnameserver 127.0.0.53\\n\" > /etc/resolv.conf'");
    const printed = await typed('dig localhost');
    expect(printed.match(/communications error to 10\.0\.0\.2#53: connection refused/g)).toHaveLength(3);
    expect(printed).toContain(';; SERVER: 127.0.0.53#53(127.0.0.53) (UDP)');
  });
});

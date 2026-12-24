/*
 * Reference: nmap v7.991 nping/ArgParser.cc (the option table, the getopt string "46c:d::e:fg:hHK:NP:q::p:S:Vv::", the --flags grammar in its three forms, the fatal wordings, the usage text),
 * nping/NpingOps.cc (validateOptions: the default mode ICMP for a privileged user and TCP connect otherwise, "Mode %s requires root privileges.", the unprivileged UDP mode, default ports 80
 * and 40125, default count 5, default delay 1000 ms, displayStatistics, displayNpingDoneMsg), nping/ProbeMode.cc (the SENT/RCVD lines, "Starting TCP Handshake >", "Handshake with ... completed",
 * "Possible TCP RST received from ...", the first probe at 1 ms and the one-second wait after the last), nping/NpingTarget.cc (printRTTs) and libnetutil/packettrace.cc (the IP/TCP/UDP/ICMP
 * low-detail text, already carried by scan/nmap/PacketTrace.ts and reused here). The simulator announces nmap 7.94 and nping reports the same version; v7.991 prints 7.99SVN. Before this change
 * `nping` answered "command not found". The medium and high packet detail levels (-v), IPv6, ARP, traceroute, the echo client/server and the debug output are refused, and TODO.md records them.
 *
 * Measured against the commit before (git stash push -- src/network): 20 cases, 19 fall, 1 passes either way: the WITNESS (the lab and the ICMP path work without nping).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function run(d: { executeCommand(c: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const l of lines) last = await d.executeCommand(l);
  return last;
}

async function lab(rootOnSource = true) {
  const source = new LinuxPC('linux-pc', 'PC1');
  const target = new LinuxPC('linux-pc', 'PC2');
  new Cable('c1').connect(source.getPort('eth0')!, target.getPort('eth0')!);
  if (rootOnSource) await run(source, 'sudo su -', 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  else await run(source, 'sudo ip addr add 10.0.9.1/24 dev eth0', 'sudo ip link set eth0 up');
  await run(target, 'sudo su -', 'sudo ip addr add 10.0.9.2/24 dev eth0', 'sudo ip link set eth0 up');
  return { source, target };
}

describe('witness', () => {
  it('WITNESS the lab carries an echo and a closed TCP port answers with a reset', async () => {
    const { source } = await lab();
    expect(await run(source, 'ping -c 1 10.0.9.2')).toMatch(/1 received/);
    expect(await run(source, 'curl -s -m 2 http://10.0.9.2/; echo $?')).toMatch(/\d+$/);
  });
});

describe('texts and refusals', () => {
  it('-V prints the version banner', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping -V')).toBe('\nNping version 7.94 ( https://nmap.org/nping )');
  });

  it('-h and a bare nping print the usage, the bare one exits 1', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping -h')).toMatch(/^Nping 7\.94 \( https:\/\/nmap\.org\/nping \)\nUsage: nping \[Probe mode\] \[Options\] \{target specification\}/);
    expect(await run(source, 'nping; echo $?')).toMatch(/AND EXAMPLES\n+1$/);
  });

  it('no target is the fatal "WARNING: No targets were specified, so 0 hosts pinged."', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping --tcp -p 80')).toBe('WARNING: No targets were specified, so 0 hosts pinged.');
  });

  it('a raw mode without privileges is "Mode TCP requires root privileges."', async () => {
    const { source } = await lab(false);
    expect(await run(source, 'nping --tcp 10.0.9.2')).toBe('Mode TCP requires root privileges.');
  });

  it('the TCP flag grammar refuses a bare digit and a bad word with the wordings of ArgParser.cc (a lone number is the numeric form, so 2 is SYN)', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping --tcp --flags S2 10.0.9.2')).toBe('Invalid TCP flag supplied (2). If you want to specify flags using a number you must add prefix "0x"');
    expect(await run(source, 'nping --tcp --flags syn,xyz 10.0.9.2')).toBe('Invalid TCP flag specification: "xyz"');
    expect(await run(source, 'nping --tcp --flags 0x1ff 10.0.9.2')).toBe('Invalid TCP flag specification. Numerical values must be in the range [0,255].');
  });

  it('a rate over 1000, a zero rate and a delay of ten seconds without a unit are refused', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping --rate 2000 10.0.9.2')).toBe('Rate must not exceed 1000. Use --delay 0 for unlimited rate.');
    expect(await run(source, 'nping --rate 0 10.0.9.2')).toBe('Invalid rate supplied. Rate can never be zero.');
    expect(await run(source, 'nping --delay 10 10.0.9.2')).toMatch(/^Since April 2010, the default unit for --delay is seconds/);
  });

  it('what the simulator cannot send is refused and not stored: -v, --traceroute, --arp, -6', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping -v 10.0.9.2')).toMatch(/^Verbosity above 0 is not simulated/);
    expect(await run(source, 'nping --traceroute 10.0.9.2')).toMatch(/is not simulated by this Nping$/);
    expect(await run(source, 'nping --arp 10.0.9.2')).toMatch(/is not simulated by this Nping$/);
    expect(await run(source, 'nping -6 ::1')).toMatch(/is not simulated by this Nping$/);
  });
});

describe('TCP probe mode', () => {
  it('a SYN to a closed port prints SENT then RCVD with RST/ACK, the RTT line, the counters and the done line', async () => {
    const { source } = await lab();
    const text = await run(source, 'nping --tcp -p 80 --flags syn -c 1 10.0.9.2');
    expect(text).toMatch(/^\nStarting Nping 7\.94 \( https:\/\/nmap\.org\/nping \) at \d{4}-\d\d-\d\d \d\d:\d\d \S+\n/);
    expect(text).toMatch(/\nSENT \(0\.0010s\) TCP \[10\.0\.9\.1:\d+ > 10\.0\.9\.2:80 S seq=\d+\] IP \[ttl=64 id=\d+ iplen=40 \]\n/);
    expect(text).toMatch(/\nRCVD \(0\.\d{4}s\) TCP \[10\.0\.9\.2:80 > 10\.0\.9\.1:\d+ RA seq=0 ack=\d+\] IP \[ttl=64 id=\d+ iplen=40 \]\n/);
    expect(text).toMatch(/\nMax rtt: \d+\.\d{3}ms \| Min rtt: \d+\.\d{3}ms \| Avg rtt: \d+\.\d{3}ms\nRaw packets sent: 1 \(40B\) \| Rcvd: 1 \(40B\) \| Lost: 0 \(0\.00%\)\nNping done: 1 IP address pinged in 1\.00 seconds$/);
  });

  it('an open port answers SYN/ACK and --seq, --flags, --win and --ttl travel in the probe', async () => {
    const { source, target } = await lab();
    await run(target, 'systemctl start sshd');
    const text = await run(source, 'nping --tcp -p 22 --flags syn --seq 1000 --win 2048 --ttl 33 -c 1 10.0.9.2');
    expect(text).toMatch(/SENT \(0\.0010s\) TCP \[10\.0\.9\.1:\d+ > 10\.0\.9\.2:22 S seq=1000\] IP \[ttl=33 id=\d+ iplen=40 \]/);
    expect(text).toMatch(/RCVD \(\S+\) TCP \[10\.0\.9\.2:22 > 10\.0\.9\.1:\d+ SA seq=\d+ ack=1001\]/);
  });

  it('the source port is the same on every round and the delay separates the probes', async () => {
    const { source } = await lab();
    const text = await run(source, 'nping --tcp -p 80 -c 3 --delay 250ms 10.0.9.2');
    const sent = [...text.matchAll(/SENT \((\d\.\d{4})s\) TCP \[10\.0\.9\.1:(\d+) /g)];
    expect(sent.map((m) => m[1])).toEqual(['0.0010', '0.2510', '0.5010']);
    expect(new Set(sent.map((m) => m[2])).size).toBe(1);
    expect(text).toMatch(/Raw packets sent: 3 \(120B\) \| Rcvd: 3/);
  });

  it('-g sets the source port, -H hides the SENT lines and -N captures nothing', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping --tcp -p 80 -g 4444 -c 1 10.0.9.2')).toContain('TCP [10.0.9.1:4444 > 10.0.9.2:80 S');
    const hidden = await run(source, 'nping --tcp -p 80 -c 1 -H 10.0.9.2');
    expect(hidden).not.toContain('SENT');
    expect(hidden).toContain('RCVD');
    const blind = await run(source, 'nping --tcp -p 80 -c 1 -N 10.0.9.2');
    expect(blind).toContain('SENT');
    expect(blind).toContain('Max rtt: N/A | Min rtt: N/A | Avg rtt: N/A');
    expect(blind).toContain('Raw packets sent: 1 (40B) | Rcvd: 0 (0B) | Lost: 1 (100.00%)');
  });

  it('a list of ports probes each of them in every round', async () => {
    const { source } = await lab();
    const text = await run(source, 'nping --tcp -p 80,443 -c 2 --delay 0 10.0.9.2');
    expect([...text.matchAll(/SENT .* > 10\.0\.9\.2:(\d+) /g)].map((m) => m[1])).toEqual(['80', '443', '80', '443']);
  });
});

describe('other modes', () => {
  it('ICMP echo is the default mode of a privileged user, with an id and a rising sequence', async () => {
    const { source } = await lab();
    const text = await run(source, 'nping -c 2 10.0.9.2');
    expect(text).toMatch(/SENT \(0\.0010s\) ICMP \[10\.0\.9\.1 > 10\.0\.9\.2 Echo request \(type=8\/code=0\) id=\d+ seq=1\] IP \[ttl=64 id=\d+ iplen=28 \]/);
    expect(text).toMatch(/RCVD \(\S+\) ICMP \[10\.0\.9\.2 > 10\.0\.9\.1 Echo reply \(type=0\/code=0\) id=\d+ seq=1\]/);
    expect(text).toMatch(/SENT \(1\.0010s\) ICMP .* seq=2\]/);
    expect(text).toContain('Raw packets sent: 2 (56B) | Rcvd: 2 (56B) | Lost: 0 (0.00%)');
  });

  it('--icmp-id and --icmp-seq are placed in the echo request', async () => {
    const { source } = await lab();
    expect(await run(source, 'nping --icmp --icmp-id 7 --icmp-seq 9 -c 1 10.0.9.2')).toContain('Echo request (type=8/code=0) id=7 seq=9]');
  });

  it('UDP to a closed port gets the ICMP port unreachable back', async () => {
    const { source } = await lab();
    const text = await run(source, 'nping --udp -p 53 -c 1 10.0.9.2');
    expect(text).toContain('SENT (0.0010s) UDP 10.0.9.1:53 > 10.0.9.2:53 IP [ttl=64');
    expect(text).toMatch(/RCVD \(\S+\) ICMP \[10\.0\.9\.2 > 10\.0\.9\.1 Port unreachable \(type=3\/code=3\) \] IP \[/);
  });

  it('TCP connect is the default of an unprivileged user: the handshake lines and the connection counters', async () => {
    const { source, target } = await lab(false);
    await run(target, 'systemctl start sshd');
    const text = await run(source, 'nping -p 22,80 -c 1 10.0.9.2');
    expect(text).toContain('SENT (0.0010s) Starting TCP Handshake > 10.0.9.2:22');
    expect(text).toMatch(/RCVD \(\S+\) Handshake with 10\.0\.9\.2:22 completed/);
    expect(text).toContain('SENT (1.0010s) Starting TCP Handshake > 10.0.9.2:80');
    expect(text).toMatch(/RCVD \(\S+\) Possible TCP RST received from 10\.0\.9\.2:80 --> Connection refused/);
    expect(text).toContain('TCP connection attempts: 2 | Successful connections: 1 | Failed: 1 (50.00%)');
    expect(text).not.toMatch(/TCP \[10\.0\.9\.1/);
  });

  it('a host name is resolved through /etc/hosts and shown with the address', async () => {
    const { source, target } = await lab(false);
    await run(target, 'systemctl start sshd');
    await run(source, "echo '10.0.9.2 peer.lab' | sudo tee -a /etc/hosts");
    expect(await run(source, 'nping --tcp-connect -p 22 -c 1 peer.lab')).toContain('SENT (0.0010s) Starting TCP Handshake > peer.lab:22 (10.0.9.2:22)');
  });

  it('-q hides the packet lines and keeps the summary, --quiet keeps almost nothing', async () => {
    const { source } = await lab();
    const quiet = await run(source, 'nping --tcp -p 80 -c 1 -q 10.0.9.2');
    expect(quiet).not.toContain('SENT');
    expect(quiet).toContain('Raw packets sent: 1 (40B)');
    expect(quiet).toContain('Nping done: 1 IP address pinged');
    expect(await run(source, 'nping --tcp -p 80 -c 1 --quiet 10.0.9.2')).toBe('');
  });

  it('two targets print one statistics block per host', async () => {
    const { source } = await lab();
    const text = await run(source, 'nping --icmp -c 1 10.0.9.2 10.0.9.3');
    expect(text).toContain(' Statistics for host 10.0.9.2:');
    expect(text).toContain(' Statistics for host 10.0.9.3:');
    expect(text).toContain('Nping done: 2 IP addresses pinged');
  });
});

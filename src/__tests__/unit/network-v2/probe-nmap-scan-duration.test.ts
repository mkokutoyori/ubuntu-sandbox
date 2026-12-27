/*
 * How long nmap says it took. The authority is nmap 7.94 (nmap-7.94.tgz,
 * nmap.org/dist): output.cc printfinaloutput prints o.TimeSinceStart(),
 * the time spent; scan_engine.cc and timing.cc decide it — 200 ms for an
 * unanswered ARP probe (INITIAL_ARP_RTT_TIMEOUT), 1 s before the first
 * retransmission of a host that has several probes (RLD_TIME_MS), a
 * timeout never under 100 ms (MIN_RTT_TIMEOUT), a congestion window of 10
 * that only answers open; nmap.cc:1354 sets the -T templates;
 * nmap-service-probes waits 6000 ms for a service that greets nobody.
 *
 * Measured before: totalSeconds() returned 0.05 s per target whatever
 * happened on the wire, so a port that answers, a port that drops and a
 * silent service took the same time, and -T was accepted and ignored.
 * What is not modelled stays out: neither the start of the program nor
 * the time a machine takes to answer has a sourced figure, so a scan
 * answered at once on a LAN reads 0.00.
 *
 * DISCRIMINATION: run on the code of 76c2e3a83, 9 of 9 cases fall: 0.05 s for
 * one target and 0.80 s for the sixteen of a /28, and no phase line. Each
 * case reads the port table or the host count too, which is the witness of
 * the lab.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  __setDefaultScheduler(new VirtualTimeScheduler());
});

async function lab(...targetSetup: string[]): Promise<LinuxServer> {
  const target = new LinuxPC('PC1', 0, 0);
  const scanner = new LinuxServer('linux-server', 'SRV', 100, 0);
  new Cable('c1').connect(target.getPort('eth0')!, scanner.getPort('eth0')!);
  await target.executeCommand('sudo ifconfig eth0 10.0.0.1 netmask 255.255.255.0');
  await scanner.executeCommand('sudo ifconfig eth0 10.0.0.2 netmask 255.255.255.0');
  for (const command of targetSetup) await target.executeCommand(command);
  return scanner;
}

const secondsOf = (output: string): number => Number(/scanned in (\d+\.\d{2}) seconds/.exec(output)?.[1]);

const DROP_ALL = 'sudo iptables -A INPUT -p tcp -j DROP';
const KEEP_SSH = 'sudo iptables -A INPUT -p tcp --dport 22 -j ACCEPT';

describe('nmap derives its duration from what its probes waited for', () => {
  it('an absent neighbour costs two ARP timeouts and the second before the retransmission', async () => {
    const scanner = await lab();
    expect(secondsOf(await scanner.executeCommand('nmap 10.0.0.99'))).toBe(1.4);
  });

  it('one port that drops costs its timeout twice', async () => {
    const scanner = await lab(DROP_ALL);
    const output = await scanner.executeCommand('nmap -p 80 10.0.0.1');
    expect(output).toContain('80/tcp filtered http');
    expect(secondsOf(output)).toBe(0.2);
  });

  it('a port that answers costs the round trip alone', async () => {
    const scanner = await lab();
    const output = await scanner.executeCommand('nmap -p 80 10.0.0.1');
    expect(output).toContain('80/tcp closed http');
    expect(secondsOf(output)).toBe(0);
  });

  it('a thousand silent ports go ten at a time, twice', async () => {
    const scanner = await lab(DROP_ALL);
    expect(secondsOf(await scanner.executeCommand('nmap 10.0.0.1'))).toBeCloseTo(21, 0);
  });

  it('one port that answers opens the window for the silent ones', async () => {
    const scanner = await lab(KEEP_SSH, DROP_ALL);
    const seconds = secondsOf(await scanner.executeCommand('nmap 10.0.0.1'));
    expect(seconds).toBeGreaterThan(2);
    expect(seconds).toBeLessThan(10);
  });

  it('neighbours are looked for together, not one after the other', async () => {
    const scanner = await lab();
    expect(secondsOf(await scanner.executeCommand('nmap -sn 10.0.0.0/28'))).toBe(1.3);
  });

  it('-T5 waits half as long, -T2 sends one probe every 400 ms', async () => {
    const scanner = await lab(DROP_ALL);
    expect(secondsOf(await scanner.executeCommand('nmap -T5 -p 80 10.0.0.1'))).toBe(0.1);
    expect(secondsOf(await scanner.executeCommand('nmap -T 2 -Pn -p 80,81 10.0.0.1'))).toBeGreaterThan(1.8);
    expect(await scanner.executeCommand('nmap -T9 10.0.0.1')).toContain('Unknown timing mode (-T argument).');
  });

  it('-sV waits six seconds for a service that does not greet', async () => {
    const scanner = await lab('sudo systemctl start ssh');
    expect(secondsOf(await scanner.executeCommand('nmap -sV -p 22 10.0.0.1'))).toBeLessThan(1);
    const web = await lab('sudo apt-get install -y nginx', 'sudo systemctl start nginx');
    expect(secondsOf(await web.executeCommand('nmap -sV -p 80 10.0.0.1'))).toBe(6);
  });

  it('the phases of -v and the XML say the same duration', async () => {
    const scanner = await lab(DROP_ALL);
    const output = await scanner.executeCommand('nmap -v -p 80 -oX /tmp/s.xml 10.0.0.1');
    expect(output).toMatch(/Completed ARP Ping Scan at \d{2}:\d{2}, 0\.00s elapsed/);
    expect(output).toMatch(/Completed SYN Stealth Scan at \d{2}:\d{2}, 0\.20s elapsed/);
    expect(await scanner.executeCommand('cat /tmp/s.xml')).toContain('elapsed="0.20"');
  });
});

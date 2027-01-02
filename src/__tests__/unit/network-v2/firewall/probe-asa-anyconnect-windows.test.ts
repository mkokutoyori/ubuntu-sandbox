/*
 * openconnect on Windows, against the ASA.
 *
 * Authorities, read at the source: openconnect v8.20 main.c (the _WIN32 branches: no -b, --pid-file, --syslog; read_stdin), tun-win32.c and wintun.c (the adapter
 * named after the server, the messages), script.c (cscript.exe), openconnect.nsi.in (the installation directory); vpnc-scripts master vpnc-script-win.js (every
 * line it echoes, the routes, addresses and servers it configures); wintun 0.13 api/adapter.c (the description `<pool> Tunnel`).
 *
 * Before the change no Windows machine had the program. Every case falls but the witness.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { Equipment } from '@/network/equipment/Equipment';
import { framesSentOn } from '../../../support/wireWatch';
import { WindowsTerminalSession } from '@/terminal/sessions/WindowsTerminalSession';
import { asaSite, joinOutside, LEFT } from '../../../support/asaTunnelLab';
import { gatewayForm, packetsIn, passing, POLICY, SPLIT, startClock, waited } from '../../../support/anyConnectLab';

beforeEach(startClock);

const PROGRAM = '"C:\\Program Files\\OpenConnect\\openconnect.exe"';
const run = (pc: WindowsPC, line: string, stdin?: string): Promise<string> => waited(pc.executeCommand(line, stdin));

async function lab(policy: readonly string[] = [...POLICY, ...SPLIT], ...extra: string[]) {
  const site = await asaSite('ASA1', LEFT);
  site.run(...gatewayForm(policy), ...extra);
  const pc = new WindowsPC('windows-pc', 'ROAD', 0, 0);
  pc.setCurrentUser('Administrator');
  const port = pc.getPorts()[0];
  joinOutside(site.fw.getPort('GigabitEthernet0/1')!, port);
  await run(pc, 'netsh interface ip set address "Ethernet 0" static 203.0.113.2 255.255.255.0 203.0.113.1');
  return { site, pc };
}

const pinOf = async (pc: WindowsPC): Promise<string> => /--servercert (\S+)/.exec(await run(pc, `${PROGRAM} --non-inter 203.0.113.1`))![1];

async function connect(pc: WindowsPC, options = ''): Promise<string> {
  const pin = await pinOf(pc);
  return run(pc, `${PROGRAM} --servercert ${pin} -u alice --passwd-on-stdin ${options} 203.0.113.1`, 'Secret123\n');
}

const reaches = async (pc: WindowsPC, address: string): Promise<boolean> => /Reply from .*TTL=/.test(await run(pc, `ping -n 1 ${address}`));

describe('openconnect on Windows', () => {
  it('witness: the machine reaches the gateway, not the network behind it', async () => {
    const { pc } = await lab();
    expect(await reaches(pc, '203.0.113.1')).toBe(true);
    expect(await reaches(pc, '10.1.1.10')).toBe(false);
  });

  it('opens the tunnel and configures the adapter as its script does', async () => {
    const { site, pc } = await lab();
    const output = await connect(pc);
    expect(output).toContain("Using Wintun device '203.0.113.1', index ");
    expect(output).toContain('Legacy IP Internet gateway: 203.0.113.1\n');
    expect(output).toMatch(/VPN Interface Identifiers : "203\.0\.113\.1" \/ \d+\nPublic VPN Gateway Address: 203\.0\.113\.1\nInternal Legacy IP Address: 10\.9\.9\.10\nInternal Legacy IP Netmask: 255\.255\.255\.0\nMTU: \d+\n/);
    expect(output).toContain('Configured 1 DNS servers: 10.1.1.53\ndone.\nConfiguring Legacy IP networks:\nConfigured Legacy IP split-include route: 10.1.1.0/24\nLegacy IP route configuration done.\nConfigured as 10.9.9.10, with SSL connected');
    expect(await reaches(pc, '10.1.1.10')).toBe(true);
    expect(await run(pc, 'ipconfig')).toMatch(/Unknown adapter 203\.0\.113\.1:[\s\S]*IPv4 Address[ .]*: 10\.9\.9\.10[\s\S]*Subnet Mask[ .]*: 255\.255\.255\.0/);
    expect(await run(pc, 'ipconfig /all')).toMatch(/Description[ .]*: OpenConnect Tunnel/);
    expect(await run(pc, 'route print -4')).toMatch(/10\.1\.1\.0 +255\.255\.255\.0 +On-link +10\.9\.9\.10/);
    expect(await run(pc, 'tasklist')).toContain('openconnect.exe');
    expect(site.run('show vpn-sessiondb anyconnect')).toMatch(/Username {5}: alice[\s\S]*Assigned IP {2}: 10\.9\.9\.10/);
  });

  it('carries the traffic inside TLS or DTLS only', async () => {
    const { pc } = await lab();
    await connect(pc);
    await passing(5);
    const seen = framesSentOn(pc as unknown as Equipment, pc.getPorts()[0].getName());
    expect(await reaches(pc, '10.1.1.10')).toBe(true);
    const outer = packetsIn(seen);
    expect(outer.length).toBeGreaterThan(0);
    expect(outer.filter(({ sourceIP, destinationIP }) => [sourceIP, destinationIP].some((each) => !each.toString().startsWith('203.0.113.')))).toEqual([]);
  });

  it('sends everything through the tunnel without a split list, except the gateway', async () => {
    const { pc } = await lab(POLICY);
    await connect(pc);
    const routes = await run(pc, 'route print -4');
    expect(routes).toMatch(/0\.0\.0\.0 +0\.0\.0\.0 +On-link +10\.9\.9\.10/);
    expect(routes).toMatch(/203\.0\.113\.1 +255\.255\.255\.255 +203\.0\.113\.1 +203\.0\.113\.2/);
    expect(await reaches(pc, '10.1.1.10')).toBe(true);
  });

  it('carries IPv6 in the same tunnel', async () => {
    const { site, pc } = await lab([...POLICY, 'split-tunnel-network-list none', 'split-tunnel-policy tunnelall'], 'ipv6 local pool VPN6 2001:db8:9::10/64 8', 'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:1::1/64', 'exit',
      'tunnel-group RA general-attributes', 'ipv6-address-pool VPN6', 'exit');
    await run(site.host as unknown as WindowsPC, 'sudo ip -6 addr add 2001:db8:1::10/64 dev eth0');
    await run(site.host as unknown as WindowsPC, 'sudo ip -6 route add default via 2001:db8:1::1');
    const output = await connect(pc);
    expect(output).toContain('Setting default IPv6 route through VPN.\nIPv6 route configuration done.\nConfigured as 10.9.9.10 + 2001:db8:9::10/64');
    expect(await run(pc, 'ping -n 1 2001:db8:1::10')).toMatch(/Reply from 2001:db8:1::10/);
  });

  it('closes the session and gives the machine back when the process is ended', async () => {
    const { site, pc } = await lab();
    const before = await run(pc, 'route print -4');
    await connect(pc);
    expect(await run(pc, 'taskkill /F /IM openconnect.exe')).toContain('SUCCESS');
    await passing(5);
    expect(site.run('show vpn-sessiondb anyconnect')).toBe('');
    expect(await run(pc, 'route print -4')).toBe(before);
    expect(await run(pc, 'ipconfig')).not.toContain('Unknown adapter');
  });

  it('refuses to create the adapter without administrator privileges', async () => {
    const { site, pc } = await lab();
    pc.setCurrentUser('User');
    expect(await connect(pc)).toContain("Could not create Wintun adapter '203.0.113.1': Access is denied.\nAccess denied creating Wintun adapter. Are you running with Administrator privileges?\nSet up tun device failed; exiting");
    await passing(5);
    expect(await reaches(pc, '10.1.1.10')).toBe(false);
    expect(site.run('show vpn-sessiondb anyconnect')).not.toContain('SSL-Tunnel');
  });

  it('netsh takes the index of an interface and its MTU, like the lines of the script', async () => {
    const { pc } = await lab();
    const index = /^ +(\d+) +\d+ +1500 +connected +Ethernet 0/m.exec(await run(pc, 'netsh interface ipv4 show interfaces'))![1];
    expect(await run(pc, `netsh interface ipv4 set subinterface ${index} mtu=1400 store=active`)).toBe('Ok.');
    expect(await run(pc, 'netsh interface ipv4 show interfaces')).toMatch(/ 1400 +connected +Ethernet 0/);
    expect(await run(pc, 'netsh interface ipv4 set subinterface 99 mtu=1400')).toBe('The interface "99" was not found.');
    expect(await run(pc, `netsh interface ipv6 set subinterface ${index} mtu=600`)).toBe('The parameter is incorrect.');
  });

  it('has no background mode, and says so like the real program', async () => {
    const { pc } = await lab();
    const output = await run(pc, `${PROGRAM} -b 203.0.113.1`);
    expect(output).toContain('Usage:  openconnect [options] <server>');
    expect(output).not.toContain('--pid-file');
    expect(output).toContain('vpnc-script-win.js');
    expect(await run(pc, `${PROGRAM} --version`)).toMatch(/^OpenConnect version v8\.20\n/);
  });

  it('asks the questions on the console and stops on Ctrl+C', async () => {
    const { site, pc } = await lab();
    const pin = await pinOf(pc);
    const session = new WindowsTerminalSession('t', pc);
    const keys = { ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
    const enter = async (text: string): Promise<void> => {
      if (session.currentInputMode.type === 'password') session.setPasswordBuf(text); else if (session.currentInputMode.type === 'interactive-text') session.setInputBuf(text); else session.setInput(text);
      session.handleKey({ key: 'Enter', ...keys });
      await passing(20);
    };
    await enter(`${PROGRAM} --servercert ${pin} 203.0.113.1`);
    await enter('alice');
    expect(session.currentInputMode.type).toBe('password');
    await enter('Secret123');
    const shown = (): string => session.lines.map(({ text }) => text).join('\n');
    expect(shown()).toContain('Configured as 10.9.9.10, with SSL connected');
    expect(site.run('show vpn-sessiondb anyconnect')).toContain('alice');
    session.handleKey({ key: 'c', ...keys, ctrlKey: true });
    await passing(5);
    expect(shown()).toContain('User cancelled (SIGINT/SIGTERM); exiting.');
    expect(site.run('show vpn-sessiondb anyconnect')).toBe('');
  });
});

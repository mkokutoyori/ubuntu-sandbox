/*
 * Gaps met while the IPsec book was being written, each measured on its labs:
 *  - `no ip access-list` also removed the `ip access-group` of the interface; IOS keeps the reference, and an absent list filters nothing;
 *  - a datagram that the router itself sends over UDP (syslog, NTP, RADIUS) crossed the crypto map in clear text;
 *  - `iptables -j TCPMSS` was refused;
 *  - a refused phase 2 left `display ike error-info` empty;
 *  - `rightid` was not compared with the identity presented by the responder, and `@name` kept its `@`;
 *  - a trustpoint without `revocation-check` displayed `crl`, the default of the command reference, and checked nothing.
 *
 * Texts: strongSwan 5.9.5 sa/ikev2/tasks/ike_auth.c and sa/ikev1/tasks/main_mode.c; iptables captured on a real iptables 1.8.10 (nf_tables), whose
 * TCPMSS extension is the one of the 1.8.7 that the simulator announces; the clamping rules are those of net/netfilter/xt_TCPMSS.c (v5.15).
 *
 * Discriminated on mandeng before this change: 10 of 11 cases fall. The one that passes either way is the witness, the 1460 of a
 * SYN that no rule touches.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'path';
import type { Equipment } from '@/network';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import type { TcpSegment } from '@/network/tcp/types';
import type { IPv4Packet } from '@/network/core/types';
import { runTutorial } from '@/labs/tutorial/engine';
import { fortios, ios, linux, vrp } from '@/labs/tutorial/deviceSteps';
import { BOOK_OPENS_AT } from '@/labs/ipsecZeroToHero/plan';
import { mapRevocationCheck } from '@/network/devices/shells/cisco/CiscoSecurityCommands';
import { openBookAt, openedLikeTheImportButton } from '../../support/tutorialBook';
import { linuxGatewayLab, simulatedClock, strongswan, type LinuxGatewayLab } from '../../support/linuxGatewayLab';

const LAB = resolve(process.cwd(), 'tutoriels/ipsec-de-zero-a-heros/labs/04-fin-partie-4.json');

describe('on the gateways of the book', () => {
  let devices: Map<string, Equipment>;
  type Line = readonly [typeof ios, string, string];
  const play = async (...lines: readonly Line[]): Promise<string[]> => {
    const steps = lines.map(([kind, device, input], index) => kind(`s${index}`, device, input, [], { advanceMs: 1_000 }));
    return (await runTutorial(devices, steps)).records.map((record) => record.output);
  };

  beforeEach(async () => {
    openBookAt(BOOK_OPENS_AT);
    devices = (await openedLikeTheImportButton(LAB)).devices;
  });

  it('an access list that is removed leaves its access-group behind, and filters nothing', async () => {
    const [config, ping] = await play(
      [ios, 'R-KERMARIC', 'enable\nconfigure terminal\nno ip access-list extended PORTE-INTERNET\nend\nshow running-config interface GigabitEthernet0/0'],
      [linux, 'NOMADE-LNX', 'ping -c 2 203.0.113.10'],
    );
    expect(config).toContain(' ip access-group PORTE-INTERNET in');
    expect(ping).toContain(' 0% packet loss');
  });

  it('the syslog of the router goes through its crypto map', async () => {
    const counters: Line = [ios, 'R-KERMARIC', 'enable\nshow crypto ipsec sa peer 203.0.113.2 | include encaps'];
    const encapsulated = (text: string): number => Number(/#pkts encaps: (\d+)/.exec(text)?.[1]);
    const [, before, , after] = await play(
      [linux, 'SRV-ERP', 'ping -c 3 10.20.0.1'], counters,
      [ios, 'R-KERMARIC', 'enable\nconfigure terminal\nlogging host 10.10.0.20\nlogging source-interface GigabitEthernet0/1\nend'], counters,
    );
    expect(encapsulated(before)).toBeGreaterThan(0);
    expect(encapsulated(after)).toBeGreaterThan(encapsulated(before));
  });

  it('VRP dates and names a phase 2 that was refused', async () => {
    const [, , errors] = await play(
      [fortios, 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit VPN-ANCELIN-P2\nset proposal aes256-sha512\nnext\nend'],
      [linux, 'PC-ANCELIN', 'ping -c 1 10.10.0.20'],
      [vrp, 'R-ANCELIN', 'display ike error-info'],
    );
    expect(errors).toContain('current info Num :1');
    expect(errors).toMatch(/203\.0\.113\.2 +500 +phase2 proposal or pfs mismatch +v2 +2026-12-28 /);
  });
});

describe('the default of revocation-check', () => {
  it('is the revocation list, and only `none` waives it', () => {
    expect(mapRevocationCheck(undefined)).toBe('crl-strict');
    expect(mapRevocationCheck('none')).toBe('none');
  });
});

describe('between two Linux gateways', () => {
  let lab: LinuxGatewayLab;
  const on = (device: LinuxServer, command: string): Promise<string> => device.executeCommand(command);
  const site = (settings: readonly string[]): string[] => [
    'conn site', ...['authby=secret', 'ike=aes256-sha256-modp2048!', 'esp=aes256-sha256!', 'auto=add', ...settings].map((line) => `  ${line}`),
  ];
  const west = (version: string, ...more: string[]): string[] => site([
    `keyexchange=${version}`, 'left=198.51.100.1', 'leftsubnet=10.1.0.0/24', 'right=198.51.100.2', 'rightsubnet=10.2.0.0/24', ...more]);
  const east = (version: string, ...more: string[]): string[] => site([
    `keyexchange=${version}`, 'left=198.51.100.2', 'leftsubnet=10.2.0.0/24', 'right=198.51.100.1', 'rightsubnet=10.1.0.0/24', ...more]);

  beforeEach(async () => {
    simulatedClock();
    lab = await linuxGatewayLab();
  });

  it('`@name` is the name itself, and both ends agree on it', async () => {
    await strongswan(lab.eastGateway, east('ikev2', 'leftid=@east.example'), [': PSK "Moulin-7719"']);
    await strongswan(lab.westGateway, west('ikev2', 'rightid=@east.example'), [': PSK "Moulin-7719"']);
    const up = await on(lab.westGateway, 'sudo ipsec up site');
    expect(up).toContain('established between 198.51.100.1[198.51.100.1]...198.51.100.2[east.example]');
  });

  it('a responder that presents another identity is refused by the initiator, IKEv2', async () => {
    await strongswan(lab.eastGateway, east('ikev2', 'leftid=@east.example'), [': PSK "Moulin-7719"']);
    await strongswan(lab.westGateway, west('ikev2', 'rightid=@autre.example'), [': PSK "Moulin-7719"']);
    const up = await on(lab.westGateway, 'sudo ipsec up site');
    expect(up).toContain("authentication of 'east.example' with pre-shared key successful");
    expect(up).toContain("constraint check failed: identity 'autre.example' required ");
    expect(up).toContain("establishing connection 'site' failed");
  });

  it('and in main mode, IKEv1', async () => {
    await strongswan(lab.eastGateway, east('ikev1', 'leftid=@east.example'), [': PSK "Moulin-7719"']);
    await strongswan(lab.westGateway, west('ikev1', 'rightid=@autre.example'), [': PSK "Moulin-7719"']);
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain("IDir 'east.example' does not match to 'autre.example'");
  });

  const SYN = '-p tcp --tcp-flags SYN,RST SYN';

  const offeredMss = async (): Promise<number | undefined> => {
    const seen: number[] = [];
    lab.east.getPort('eth0')!.attachTap(({ frame }) => {
      const packet = frame.payload as IPv4Packet;
      const segment = packet?.payload as TcpSegment | undefined;
      const mss = segment?.type === 'tcp' && segment.flags.syn && !segment.flags.ack ? segment.options.find((option) => option.kind === 'mss') : undefined;
      if (mss?.kind === 'mss') seen.push(mss.value);
    });
    await on(lab.west, 'nc -zv -w 2 10.2.0.10 22');
    return seen[0];
  };

  it('witness: without a rule the SYN keeps the 1460 of an Ethernet link', async () => {
    expect(await offeredMss()).toBe(1460);
  });

  it('--set-mss lowers the MSS of a forwarded SYN, and never raises it', async () => {
    await on(lab.westGateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS --set-mss 1300`);
    expect(await offeredMss()).toBe(1300);
    await on(lab.westGateway, `sudo iptables -t mangle -F FORWARD`);
    await on(lab.westGateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS --set-mss 9000`);
    expect(await offeredMss()).toBe(1460);
  });

  it('--clamp-mss-to-pmtu follows the narrowest side, and the room left by the tunnel', async () => {
    await on(lab.westGateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS --clamp-mss-to-pmtu`);
    expect(await offeredMss()).toBe(1460);
    await on(lab.westGateway, 'sudo ip link set eth0 mtu 1400');
    expect(await offeredMss()).toBe(1360);
    await on(lab.westGateway, 'sudo ip link set eth0 mtu 1500');
    await strongswan(lab.eastGateway, east('ikev2'), [': PSK "Moulin-7719"']);
    await strongswan(lab.westGateway, west('ikev2'), [': PSK "Moulin-7719"']);
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain('established successfully');
    const inTunnel = await offeredMss();
    expect(inTunnel).toBeGreaterThan(1300);
    expect(inTunnel).toBeLessThan(1420);
  });

  it('is listed, saved and refused as iptables does', async () => {
    const gateway = lab.westGateway;
    await on(gateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS --clamp-mss-to-pmtu`);
    await on(gateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS --clamp-mss-to-pmtu --set-mss 0x500`);
    expect(await on(gateway, 'sudo iptables -t mangle -S FORWARD')).toContain([
      '-A FORWARD -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu',
      '-A FORWARD -p tcp -m tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1280',
    ].join('\n'));
    const listing = await on(gateway, 'sudo iptables -t mangle -L FORWARD -n');
    expect(listing).toContain('TCPMSS clamp to PMTU');
    expect(listing).toContain('TCPMSS set 1280');
    expect(await on(gateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS`)).toContain('TCPMSS target: At least one parameter is required');
    expect(await on(gateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS --set-mss 99999`))
      .toContain('TCPMSS: bad value for option "--set-mss", or out of range (0-65515).');
    expect(await on(gateway, `sudo iptables -t mangle -A FORWARD ${SYN} -j TCPMSS --set-mss 1300 --set-mss 1200`))
      .toContain('TCPMSS: option "--set-mss" can only be used once.');
    expect(await on(gateway, 'sudo iptables -t mangle -A FORWARD -p udp -j TCPMSS --set-mss 1300'))
      .toContain('RULE_APPEND failed (Invalid argument): rule in chain FORWARD');
    expect(await on(gateway, `sudo iptables -t mangle -A PREROUTING ${SYN} -j TCPMSS --clamp-mss-to-pmtu`))
      .toContain('RULE_APPEND failed (Invalid argument): rule in chain PREROUTING');
  });
});

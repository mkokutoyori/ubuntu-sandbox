/*
 * Le SAD, le SPD et le chemin de donnees xfrm d'une passerelle Linux, et ce que `ip xfrm` en imprime.
 *
 * Mesure de depart : `ip xfrm state add` rangeait des chaines que rien ne lisait, `ip xfrm state` seul
 * imprimait l'usage, la liste tronquait les cles, et un paquet de transit partait en clair quelle que soit
 * la politique posee.
 *
 * L'AUTORITE : iproute2 v5.15.0 (ip/ipxfrm.c, xfrm_state.c, xfrm_policy.c, xfrm_monitor.c, lib/utils.c) pour
 * les textes, les refus et les sorties 1/2/255 ; iptables 1.8.7 (extensions/libxt_policy.c) pour `-m policy` ;
 * la configuration du noyau 5.15.0-130 d'Ubuntu (CONFIG_XFRM_SUB_POLICY=n, donc aucun `ptype main`).
 *
 * Discrimination (sources remises au commit c67a52f4a) : 15 cas, 13 tombent. Passent des deux cotes :
 *  - « witness: without any policy » : temoin, il prouve le laboratoire ;
 *  - « a source rewritten by MASQUERADE » : non-regression, avant le correctif rien n'etait jamais chiffre.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IP_PROTO_ICMP } from '@/network/core/types';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { isEsp, linuxGatewayLab, simulatedClock, type, typeOnClock, type LinuxGatewayLab } from '../../support/linuxGatewayLab';

const CIPHER_KEY = `0x${'11'.repeat(32)}`;
const DIGEST_KEY = `0x${'22'.repeat(32)}`;
const WEST_TO_EAST = 'src 198.51.100.1 dst 198.51.100.2';
const EAST_TO_WEST = 'src 198.51.100.2 dst 198.51.100.1';

const state = (path: string, spi: string, extra = '', cipherKey = CIPHER_KEY): string =>
  `sudo ip xfrm state add ${path} proto esp spi ${spi} reqid 1 mode tunnel auth sha256 ${DIGEST_KEY} enc 'cbc(aes)' ${cipherKey}${extra}`;
const policy = (selector: string, direction: string, path: string): string =>
  `sudo ip xfrm policy add ${selector} dir ${direction} tmpl ${path} proto esp reqid 1 mode tunnel`;
const OUT_WEST = 'src 10.1.0.0/24 dst 10.2.0.0/24';
const OUT_EAST = 'src 10.2.0.0/24 dst 10.1.0.0/24';

async function handMadeTunnel(lab: LinuxGatewayLab, eastCipherKey = CIPHER_KEY): Promise<string[]> {
  return [
    ...await type(lab.westGateway, [
      state(WEST_TO_EAST, '0x1001'), state(EAST_TO_WEST, '0x1002', ' replay-window 32'),
      policy(OUT_WEST, 'out', WEST_TO_EAST), policy(OUT_EAST, 'fwd', EAST_TO_WEST), policy(OUT_EAST, 'in', EAST_TO_WEST),
    ]),
    ...await type(lab.eastGateway, [
      state(WEST_TO_EAST, '0x1001', '', eastCipherKey), state(EAST_TO_WEST, '0x1002', '', eastCipherKey),
      policy(OUT_EAST, 'out', EAST_TO_WEST), policy(OUT_WEST, 'fwd', WEST_TO_EAST), policy(OUT_WEST, 'in', WEST_TO_EAST),
    ]),
  ];
}

let clock: VirtualTimeScheduler;
let lab: LinuxGatewayLab;
const pingEast = (): Promise<string> => typeOnClock(clock, lab.west, 'ping -c 1 10.2.0.10');

beforeEach(async () => {
  clock = simulatedClock();
  lab = await linuxGatewayLab();
});

describe('a tunnel laid by hand between two Linux gateways', () => {
  it('witness: without any policy the two LANs reach each other in clear', async () => {
    expect(await pingEast()).toContain('1 received');
    expect(lab.wan.some(isEsp)).toBe(false);
    expect(lab.wan.filter(packet => packet.protocol === IP_PROTO_ICMP)).toHaveLength(2);
  });

  it('forwarded traffic is encapsulated both ways and the clear packet never reaches the WAN', async () => {
    expect((await handMadeTunnel(lab)).filter(output => output !== '')).toEqual([]);
    expect(await pingEast()).toContain('1 received');
    expect(lab.wan.map(packet => `${packet.sourceIP} ${packet.destinationIP} ${packet.protocol}`)).toEqual([
      '198.51.100.1 198.51.100.2 50', '198.51.100.2 198.51.100.1 50',
    ]);
  });

  it('the hexadecimal keys drive the cipher: another key on the far side loses the packet', async () => {
    await handMadeTunnel(lab, `0x${'33'.repeat(32)}`);
    expect(await pingEast()).toContain('0 received');
    expect(lab.wan.filter(isEsp)).toHaveLength(1);
  });

  it('a clear packet that an inbound policy covers is dropped', async () => {
    await type(lab.westGateway, [policy(OUT_EAST, 'fwd', EAST_TO_WEST)]);
    expect(await pingEast()).toContain('0 received');
    expect(lab.wan.filter(packet => packet.protocol === IP_PROTO_ICMP)).toHaveLength(2);
    await type(lab.westGateway, ['sudo ip xfrm policy flush']);
    expect(await pingEast()).toContain('1 received');
  });

  it('a decapsulated packet without a fwd policy is refused, as the kernel does', async () => {
    await handMadeTunnel(lab);
    await type(lab.eastGateway, ['sudo ip xfrm policy delete src 10.1.0.0/24 dst 10.2.0.0/24 dir fwd']);
    expect(await pingEast()).toContain('0 received');
  });

  it('a policy without its state drops the packet instead of sending it in clear', async () => {
    await handMadeTunnel(lab);
    await type(lab.westGateway, ['sudo ip xfrm state flush']);
    expect(await pingEast()).toContain('0 received');
    expect(lab.wan).toEqual([]);
  });

  it('a source rewritten by MASQUERADE no longer matches the policy and leaves in clear', async () => {
    await handMadeTunnel(lab);
    await type(lab.westGateway, ['sudo iptables -t nat -A POSTROUTING -o eth0 -j MASQUERADE']);
    await pingEast();
    expect(lab.wan.filter(isEsp)).toEqual([]);
    expect(lab.wan[0]?.sourceIP.toString()).toBe('198.51.100.1');
  });
});

describe('ip xfrm prints what ipxfrm.c of iproute2 5.15 prints', () => {
  beforeEach(async () => { await handMadeTunnel(lab); });

  it('state list', async () => {
    await pingEast();
    expect((await lab.westGateway.executeCommand('sudo ip xfrm state')).split('\n')).toEqual([
      'src 198.51.100.2 dst 198.51.100.1',
      '\tproto esp spi 0x00001002 reqid 1 mode tunnel',
      '\treplay-window 32 ',
      `\tauth-trunc hmac(sha256) ${DIGEST_KEY} 96`,
      `\tenc cbc(aes) ${CIPHER_KEY}`,
      '\tanti-replay context: seq 0x1, oseq 0x0, bitmap 0x00000001',
      '\tsel src 0.0.0.0/0 dst 0.0.0.0/0 ',
      'src 198.51.100.1 dst 198.51.100.2',
      '\tproto esp spi 0x00001001 reqid 1 mode tunnel',
      '\treplay-window 0 ',
      `\tauth-trunc hmac(sha256) ${DIGEST_KEY} 96`,
      `\tenc cbc(aes) ${CIPHER_KEY}`,
      '\tanti-replay context: seq 0x0, oseq 0x1, bitmap 0x00000000',
      '\tsel src 0.0.0.0/0 dst 0.0.0.0/0 ',
    ]);
  });

  it('policy list, newest first', async () => {
    expect((await lab.westGateway.executeCommand('sudo ip xfrm policy')).split('\n').slice(0, 4)).toEqual([
      'src 10.2.0.0/24 dst 10.1.0.0/24 ', '\tdir in priority 0 ',
      '\ttmpl src 198.51.100.2 dst 198.51.100.1', '\t\tproto esp reqid 1 mode tunnel',
    ]);
    expect(await lab.westGateway.executeCommand('sudo ip xfrm policy list dir out')).toContain('src 10.1.0.0/24 dst 10.2.0.0/24 \n\tdir out priority 0 ');
  });

  it('-s adds sizes, lifetimes and counters', async () => {
    await pingEast();
    const text = await lab.westGateway.executeCommand('sudo ip -s xfrm state get src 198.51.100.2 dst 198.51.100.1 proto esp spi 0x1002');
    expect(text).toContain('\tproto esp spi 0x00001002(4098) reqid 1(0x00000001) mode tunnel\n\treplay-window 32 seq 0x00000000 flag  (0x00000000)');
    expect(text).toContain(`enc cbc(aes) ${CIPHER_KEY} (256 bits)`);
    expect(text).toContain('\tlifetime config:\n\t  limit: soft (INF)(bytes), hard (INF)(bytes)');
    expect(text).toMatch(/\tlifetime current:\n\t {2}84\(bytes\), 1\(packets\)\n\t {2}add 2026-12-28 07:30:0\d use 2026-12-28 07:30:0\d/);
    expect(text).toContain('\tstats:\n\t  replay-window 0 replay 0 failed 0');
  });

  it('count, flush, and the refusals of ip and of the kernel with their exit status', async () => {
    const answer = (command: string): Promise<string> => lab.westGateway.executeCommand(`${command}; echo $?`);
    expect(await lab.westGateway.executeCommand('sudo ip xfrm state count')).toBe('\t SAD count 2');
    expect(await lab.westGateway.executeCommand('sudo ip xfrm policy count')).toBe('\t SPD IN  1 OUT 1 FWD 1');
    expect(await answer(state(WEST_TO_EAST, '0x1001'))).toBe('RTNETLINK answers: File exists\n2');
    expect(await answer('sudo ip xfrm state add src 192.0.2.1 dst 192.0.2.2 proto esp spi 5 enc aes 0x11')).toBe('RTNETLINK answers: Invalid argument\n2');
    expect(await answer('sudo ip xfrm state add src 192.0.2.1 dst 192.0.2.2 proto esp spi 5 enc rot13 0x11')).toBe('RTNETLINK answers: Function not implemented\n2');
    expect(await answer('sudo ip xfrm state add src 192.0.2.1')).toBe('Error: argument "XFRM-PROTO" is required\n255');
    expect(await answer('sudo ip xfrm state zorglub')).toBe('Command "zorglub" is unknown, try "ip xfrm state help".\n255');
    expect(await answer('sudo ip xfrm state delete dst 192.0.2.2 proto esp spi 5')).toBe('RTNETLINK answers: No such process\n2');
    expect(await answer('sudo ip xfrm state flush')).toMatch(/^\n?0$/);
    expect(await lab.westGateway.executeCommand('sudo ip xfrm state')).toBe('');
  });

  it('a state whose hard limit is reached leaves the SAD', async () => {
    await type(lab.westGateway, ['sudo ip xfrm state flush', state(WEST_TO_EAST, '0x1001', ' limit time-hard 60')]);
    clock.advance(59_000);
    expect(await lab.westGateway.executeCommand('sudo ip xfrm state count')).toBe('\t SAD count 1');
    clock.advance(2_000);
    expect(await lab.westGateway.executeCommand('sudo ip xfrm state count')).toBe('\t SAD count 0');
  });

  it('ip xfrm monitor shows an addition and a flush', async () => {
    const seen: string[] = [];
    const stop = lab.westGateway.monitorXfrm(['SA'], { stats: false, oneline: false }, (block) => { seen.push(block); });
    await type(lab.westGateway, [state('src 192.0.2.1 dst 192.0.2.2', '7'), 'sudo ip xfrm state flush', 'sudo ip xfrm policy flush']);
    stop();
    expect(seen.map(block => block.split('\n')[0])).toEqual(['src 192.0.2.1 dst 192.0.2.2', 'Flushed state proto 0']);
  });
});

describe('iptables -m policy (libxt_policy.c 1.8.7) tells tunnelled traffic from clear traffic in FORWARD', () => {
  beforeEach(async () => {
    await type(lab.westGateway, [
      'sudo iptables -P FORWARD DROP',
      'sudo iptables -A FORWARD -s 10.2.0.0/24 -m policy --dir in --pol ipsec --proto esp -j ACCEPT',
      'sudo iptables -A FORWARD -d 10.2.0.0/24 -m policy --dir out --pol ipsec --mode tunnel --tunnel-dst 198.51.100.2 -j ACCEPT',
    ]);
  });

  it('the clear packet is dropped, the tunnelled one passes', async () => {
    expect(await pingEast()).toContain('0 received');
    await handMadeTunnel(lab);
    expect(await pingEast()).toContain('1 received');
  });

  it('listing, saving and the missing --dir', async () => {
    expect(await lab.westGateway.executeCommand('sudo iptables -L FORWARD -n')).toContain('policy match dir in pol ipsec proto 50');
    expect(await lab.westGateway.executeCommand('sudo iptables -S FORWARD'))
      .toContain('-A FORWARD -d 10.2.0.0/24 -m policy --dir out --pol ipsec --mode tunnel --tunnel-dst 198.51.100.2 -j ACCEPT');
    expect(await lab.westGateway.executeCommand('sudo iptables -A INPUT -m policy --pol ipsec -j ACCEPT'))
      .toContain('policy match: neither --dir in nor --dir out specified');
  });
});

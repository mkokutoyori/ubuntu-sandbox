/*
 * The DTLS channel of AnyConnect, between an ASA 9.16 and openconnect 8.20.
 *
 * Authorities. RFC 6347 (records, HelloVerifyRequest, retransmission) and RFC 5246 (abbreviated handshake, Finished); openconnect v8.20 (dtls.c, gnutls-dtls.c,
 * cstp.c, main.c); ASA command reference (anyconnect ssl dtls enable, dtls port, show vpn-sessiondb detail anyconnect with a DTLS tunnel); syslog 722043.
 *
 * Before the change the client printed `DTLS disabled` and every packet stayed in TLS: every case falls but the witness, `--no-dtls`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Equipment } from '@/network/equipment/Equipment';
import { IP_PROTO_TCP, IP_PROTO_UDP } from '@/network/core/types';
import { framesSentOn } from '../../../support/wireWatch';
import { connect, lab, packetsIn, passing, reaches, sh, startClock, type Lab } from '../../../support/anyConnectLab';

beforeEach(startClock);

async function carriers({ pc }: Lab): Promise<readonly number[]> {
  const sent = framesSentOn(pc as unknown as Equipment, 'eth0');
  expect(await reaches(pc, '10.1.1.10')).toBe(true);
  return [...new Set(packetsIn(sent).map(({ protocol }) => protocol))];
}

const protocolLine = (network: Lab): string => /Protocol .*/.exec(network.site.run('show vpn-sessiondb anyconnect'))![0];

describe('DTLS channel', () => {
  it('witness: --no-dtls keeps the traffic in TLS', async () => {
    const network = await lab();
    expect(await connect(network, '--no-dtls')).toContain('with SSL connected and DTLS disabled');
    expect(await carriers(network)).toEqual([IP_PROTO_TCP]);
  });

  it('is offered by the gateway, resumed by the client and carries the data', async () => {
    const network = await lab();
    const said = await connect(network, '-v');
    expect(said).toMatch(/X-DTLS-Session-ID: [0-9A-F]{64}\nX-DTLS-Port: 443\n/);
    expect(said).toContain('X-DTLS12-CipherSuite: ECDHE-RSA-AES256-GCM-SHA384');
    expect(said).toContain('Established DTLS connection (using GnuTLS). Ciphersuite (DTLS1.2)-(ECDHE-RSA)-(AES-256-GCM).');
    expect(said).toContain('Initiating MTU detection (min=576, max=1406)\nNo change in MTU after detection (was 1406)');
    expect(await carriers(network)).toEqual([IP_PROTO_UDP]);
    expect((await sh(network.pc, 'ping -c 1 -s 4000 10.1.1.10'))).toContain(' 0% packet loss');
  });

  it('agrees on the suites both sides know, and stays in TLS without one', async () => {
    const network = await lab();
    expect(await connect(network, '--dtls12-ciphers AES128-SHA')).toContain('Ciphersuite (DTLS1.2)-(RSA)-(AES-128-CBC)-(SHA1).');
    expect(await carriers(network)).toEqual([IP_PROTO_UDP]);
    await sh(network.pc, 'sudo pkill openconnect');
    expect(await connect(network, '--dtls-ciphers AES128-SHA')).toContain('Set up UDP failed; using SSL instead');
    expect(network.site.run('show logging')).toContain('%ASA-5-722043: Group <RA> User <alice> IP <203.0.113.2> DTLS disabled: unable to negotiate cipher');
    expect(await carriers(network)).toEqual([IP_PROTO_TCP]);
  });

  it('falls back to TLS when UDP is blocked, and comes back to DTLS', async () => {
    const network = await lab();
    await connect(network);
    await sh(network.pc, 'sudo iptables -A INPUT -p udp --sport 443 -j DROP');
    await passing(200);
    expect(protocolLine(network)).toBe('Protocol     : AnyConnect-Parent SSL-Tunnel');
    expect(await carriers(network)).toEqual([IP_PROTO_TCP]);
    await sh(network.pc, 'sudo iptables -F');
    await passing(70);
    expect(protocolLine(network)).toBe('Protocol     : AnyConnect-Parent SSL-Tunnel DTLS-Tunnel');
    expect(await carriers(network)).toEqual([IP_PROTO_UDP]);
  });

  it('follows `dtls port` and `anyconnect ssl dtls enable`', async () => {
    const network = await lab();
    network.site.run('webvpn', 'dtls port 444', 'exit');
    expect(await connect(network, '-v')).toContain('X-DTLS-Port: 444');
    expect(await carriers(network)).toEqual([IP_PROTO_UDP]);
    await sh(network.pc, 'sudo pkill openconnect');
    network.site.run('webvpn', 'no anyconnect ssl dtls enable outside', 'exit');
    expect(network.site.run('show running-config webvpn')).toContain(' dtls port 444\n enable outside\n no anyconnect ssl dtls enable outside');
    expect(await connect(network)).toContain('No DTLS address\nSet up UDP failed; using SSL instead');
    expect(await carriers(network)).toEqual([IP_PROTO_TCP]);
  });

  it('is shown with its own counters and its ports', async () => {
    const network = await lab();
    await connect(network, '--dtls-local-port 51008');
    await reaches(network.pc, '10.1.1.10');
    const shown = network.site.run('show vpn-sessiondb detail anyconnect');
    expect(shown).toContain('DTLS-Tunnel:\n  Tunnel ID    : 1.3');
    expect(shown).toContain('  Encapsulation: DTLSv1.2                UDP Src Port : 51008\n  UDP Dst Port : 443                     Auth Mode    : userPassword');
    expect(shown).toMatch(/SSL-Tunnel:\n[\s\S]*Pkts Tx {6}: 0 +Pkts Rx {6}: 0[\s\S]*DTLS-Tunnel:\n[\s\S]*Pkts Tx {6}: 1 +Pkts Rx {6}: 1/);
    expect(network.site.run('show vpn-sessiondb')).toMatch(/DTLS-Tunnel +: +1 : +1 : +1/);
    expect(network.site.run('show logging')).toContain('First UDP SVC connection established for SVC session.');
  });
});

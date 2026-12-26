/*
 * Dead peer detection and crypto session logging. Measured before the fix: in `crypto isakmp keepalive 10 3`, the 3 was read as a number
 * of attempts sent every 10 seconds, so a dead peer was declared after 30 seconds instead of 28; without a keyword the mode was periodic;
 * the running configuration lost the IKEv2 `dpd` and `lifetime`; `crypto logging session` did not exist, and the session message was
 * written without it, only when the tunnel came up and always with port 500.
 *
 * Authority: Cisco IOS Security Command Reference A to C (official_docs), pages 657 and 748: "30 + 6 + 6 * 5 = 66 seconds" for
 * `crypto ikev2 dpd 30 6`, five aggressive retries, on-demand by default and not shown; page 805 for `crypto logging session`.
 *
 * Discriminated on the previous commit: 7 of 8 cases fall; the witness (a live peer keeps its SA) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import type { IPSecEngine } from '@/network/ipsec/IPSecEngine';
import type { IKE_SA, IPSec_SA } from '@/network/ipsec/IPSecTypes';
import { pingOnSimulatedClock } from '../../support/fastPing';
import { ipsecLab, type IpsecLab } from './_helpers/ipsecLab';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
});

const configure = async (router: CiscoRouter, ...lines: string[]): Promise<void> => {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await router.executeCommand(line);
};

const cutSilently = (lab: IpsecLab): void => lab.r1.getPort('GigabitEthernet0/1')!.getCable()!.setPacketLossRate(1);

const ping = (lab: IpsecLab) => pingOnSimulatedClock(lab.pc1, 'ping -c 2 -W 1 192.168.2.10');

function phaseOne(router: CiscoRouter): { engine: IPSecEngine; sa: () => IKE_SA | undefined; children: () => IPSec_SA[] } {
  const engine = (router as unknown as { _getIPSecEngineInternal(): IPSecEngine })._getIPSecEngineInternal();
  const stores = engine as unknown as { ikeSADB: Map<string, IKE_SA>; ipsecSADB: Map<string, IPSec_SA[]> };
  return { engine, sa: () => [...stores.ikeSADB.values()][0], children: () => [...stores.ipsecSADB.values()].flat() };
}

function secondsBeforeTeardown(router: CiscoRouter): { silence: number; probes: number } {
  const { engine, sa, children } = phaseOne(router);
  let probes = 0;
  let silence = 0;
  while (sa() !== undefined && silence < 200) {
    const current = sa()!;
    const before = current.dpdSeq ?? 0;
    current.lastDPDActivity! -= 1000;
    for (const child of children()) {
      child.lastSentMs! -= 1000;
      child.lastReceivedMs! -= 1000;
    }
    silence += 1;
    engine.runDPDCheck();
    probes += (current.dpdSeq ?? 0) - before;
  }
  return { silence, probes };
}

describe('crypto isakmp keepalive', () => {
  it('WITNESS: a live peer keeps its SA', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, 'crypto isakmp keepalive 10 3 periodic');
    await ping(lab);
    expect(secondsBeforeTeardown(lab.r1).silence).toBe(200);
  });

  it('one probe, five retries at the retry interval, then the tunnel falls', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, 'crypto isakmp keepalive 10 3 periodic');
    await ping(lab);
    cutSilently(lab);
    expect(secondsBeforeTeardown(lab.r1)).toEqual({ silence: 10 + 3 + 3 * 5, probes: 6 });
  });

  it('on demand, a silent tunnel with nothing to send is left alone', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, 'crypto isakmp keepalive 10');
    await ping(lab);
    cutSilently(lab);
    expect(secondsBeforeTeardown(lab.r1)).toEqual({ silence: 200, probes: 0 });
  });

  it('on demand, a ping left without an answer starts the probes', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, 'crypto isakmp keepalive 10');
    await ping(lab);
    cutSilently(lab);
    await ping(lab);
    expect(secondsBeforeTeardown(lab.r1).probes).toBe(6);
  });

  it('the running configuration shows what was typed, minus the defaults', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, 'crypto isakmp keepalive 10 2 on-demand', 'crypto ikev2 dpd 30 6 periodic',
      'crypto ikev2 profile PROF', 'lifetime 3600', 'dpd 20 4 on-demand', 'exit');
    const shown = await lab.r1.executeCommand('show running-config');
    expect(shown).toMatch(/^crypto isakmp keepalive 10$/m);
    expect(shown).toMatch(/^crypto ikev2 dpd 30 6 periodic$/m);
    expect(shown).toMatch(/^crypto ikev2 profile PROF\n(?: .*\n)* lifetime 3600\n dpd 20 4 on-demand$/m);
    await configure(lab.r1, 'no crypto ikev2 dpd', 'no crypto isakmp keepalive');
    expect(await lab.r1.executeCommand('show running-config')).not.toMatch(/keepalive|crypto ikev2 dpd/);
  });
});

describe('crypto logging session', () => {
  it('logs the session going up, then down', async () => {
    const lab = await ipsecLab();
    await configure(lab.r1, 'crypto logging session');
    await ping(lab);
    expect(await lab.r1.executeCommand('show logging')).toContain('%CRYPTO-5-SESSION_STATUS: Crypto tunnel is UP  .  Peer 10.0.12.2:500 ');
    await lab.r1.executeCommand('clear crypto session');
    expect(await lab.r1.executeCommand('show logging')).toContain('%CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 10.0.12.2:500 ');
  });

  it('is silent without the command', async () => {
    const lab = await ipsecLab();
    await ping(lab);
    expect(await lab.r1.executeCommand('show logging')).not.toContain('SESSION_STATUS');
  });
});

describe('VRP', () => {
  it('dpd retransmit-interval is kept and shown', async () => {
    const router = new HuaweiRouter('AR1');
    for (const line of ['system-view', 'ike peer NORD', 'dpd type periodic', 'dpd retransmit-interval 7', 'quit', 'quit']) {
      await router.executeCommand(line);
    }
    expect(await router.executeCommand('display current-configuration')).toMatch(/^ dpd retransmit-interval 7$/m);
    expect(await router.executeCommand('display ike peer name NORD verbose')).toMatch(/DPD retransmit interval +: 7$/m);
  });
});

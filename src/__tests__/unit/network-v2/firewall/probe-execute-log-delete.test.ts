/**
 * `execute policy-packet-capture delete-all` vide les captures de POLITIQUE, pas le tampon du renifleur.
 * `execute log delete`, `delete-all` et `roll` n'existent pas sur une 7.6.2 reelle (mesure sur une unite neuve).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

function laboratoire() {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = new FortiShell(fw);
  const store = fw.getLogStore();
  store.append({ at: 1, id: '0000000001', type: 'traffic', subtype: 'forward',
    level: 'notice', fields: { action: 'accept' } });
  store.append({ at: 2, id: '0000000002', type: 'traffic', subtype: 'forward',
    level: 'notice', fields: { action: 'deny' } });
  store.append({ at: 3, id: '0100032001', type: 'event', subtype: 'system',
    level: 'information', fields: { logdesc: 'Configuration changed' } });
  return { fw, sh, store };
}

describe('execute policy-packet-capture', () => {
  it('`delete-all` vide la capture', () => {
    const { fw, sh } = laboratoire();
    const capture = fw.getPolicyCaptures();
    capture.record('1', { at: 1, iface: 'port1', direction: 'in',
      frame: { srcMAC: MACAddress.broadcast(), dstMAC: MACAddress.broadcast(),
        etherType: 0x0800, payload: undefined } });
    expect(capture.total()).toBe(1);

    expect(sh.execute('execute policy-packet-capture delete-all'))
      .toBe('1 captured packets deleted');
    expect(capture.total()).toBe(0);
  });

  it('une operation inconnue est refusee', () => {
    const { sh } = laboratoire();

    expect(sh.execute('execute policy-packet-capture zorglub'))
      .toContain('unknown action "policy-packet-capture zorglub"');
  });
});

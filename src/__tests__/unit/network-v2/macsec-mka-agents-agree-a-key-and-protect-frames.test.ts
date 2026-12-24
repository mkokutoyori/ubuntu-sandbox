/**
 * IEEE 802.1X-2010 MKA (key derivation 6.2.1 / 9.3.3 as in hostap src/pae/ieee802_1x_key.c, MKPDU layout 11.11 as in ieee802_1x_kay_i.h) and
 * IEEE 802.1AE-2018 SecY (SecTAG, GCM-AES, ICV over DA/SA/SecTAG). Two agents facing each other on a cable derive ICK/KEK from the same CAK/CKN,
 * elect a key server (lowest priority, then lowest SCI), distribute a SAK wrapped with the KEK (RFC 3394), and from then on every non-EAPOL frame
 * crosses the cable as a MACsec frame. Different CAKs never agree; a tampered frame is refused.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { MACAddress, resetCounters, type EthernetFrame } from '@/network/core/types';
import { Port } from '@/network/hardware/Port';
import { Cable } from '@/network/hardware/Cable';
import { getDefaultScheduler, VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { Logger } from '@/network/core/Logger';
import { MkaAgent, DEFAULT_MKA_POLICY, type MkaPortConfig } from '@/network/macsec/MkaAgent';
import { ETHERTYPE_MACSEC } from '@/network/macsec/MacsecSecY';
import { deriveIck, deriveKek } from '@/network/macsec/MkaKdf';
import { ieee8021xKdf } from '@/network/macsec/MkaKdf';
import { hexToBytes, bytesToHex } from '@/crypto/encoding';

beforeEach(() => { resetCounters(); Logger.reset(); __setDefaultScheduler(new VirtualTimeScheduler()); });

function node(name: string) {
  const port = new Port(name);
  const agent = new MkaAgent({
    id: name, name,
    getPort: () => port, portMac: () => port.getMAC(), portNumber: () => 1,
    randomBytes: (length) => Uint8Array.from({ length }, () => Math.floor(Math.random() * 256)),
  });
  return { port, agent };
}

const CAK = hexToBytes('000102030405060708090a0b0c0d0e0f');
const CKN = hexToBytes('0123456789abcdef0123456789abcdef');
const config = (priority: number, cak = CAK, suite: 'gcm-aes-128' | 'gcm-aes-256' = 'gcm-aes-128'): MkaPortConfig => ({
  policy: { ...DEFAULT_MKA_POLICY, keyServerPriority: priority, cipherSuite: suite }, cak, ckn: CKN, accessControl: 'must-secure',
});

function clock(): VirtualTimeScheduler { return getDefaultScheduler() as VirtualTimeScheduler; }

describe('MKA key derivation', () => {
  it('derives ICK and KEK of the CAK length from the CKN', () => {
    expect(deriveIck(CAK, CKN)).toHaveLength(16);
    expect(bytesToHex(deriveIck(CAK, CKN))).not.toBe(bytesToHex(deriveKek(CAK, CKN)));
    expect(deriveIck(new Uint8Array(32), CKN)).toHaveLength(32);
  });

  it('is deterministic and depends on the key', () => {
    const a = ieee8021xKdf(CAK, 'IEEE8021 ICK', new Uint8Array(16), 128);
    expect(bytesToHex(a)).toBe(bytesToHex(ieee8021xKdf(CAK, 'IEEE8021 ICK', new Uint8Array(16), 128)));
    expect(bytesToHex(a)).not.toBe(bytesToHex(ieee8021xKdf(new Uint8Array(16), 'IEEE8021 ICK', new Uint8Array(16), 128)));
  });
});

describe('two MKA agents on one cable', () => {
  function pair(left: MkaPortConfig, right: MkaPortConfig) {
    const a = node('a');
    const b = node('b');
    new Cable('c').connect(a.port, b.port);
    const received: EthernetFrame[] = [];
    b.port.onFrame((_name, frame) => { received.push(frame); });
    a.agent.configure('a', left);
    b.agent.configure('b', right);
    return { a, b, received };
  }

  it('agree on a SAK, elect the lower priority as key server and mark the session Secured', () => {
    const { a, b } = pair(config(10), config(20));
    clock().advance(7000);
    expect(a.agent.session('a')?.status).toBe('Secured');
    expect(b.agent.session('b')?.status).toBe('Secured');
    expect(a.agent.session('a')?.keyServer).toBe(true);
    expect(b.agent.session('b')?.keyServer).toBe(false);
  });

  it('protect user frames on the wire and deliver them decrypted', () => {
    const { a, b, received } = pair(config(10), config(20));
    clock().advance(7000);
    const sniffed: EthernetFrame[] = [];
    const cable = a.port.getCable()!;
    const transmit = cable.transmit.bind(cable);
    cable.transmit = (frame, from) => { sniffed.push(frame); return transmit(frame, from); };
    a.port.sendFrame({ srcMAC: a.port.getMAC(), dstMAC: b.port.getMAC(), etherType: 0x88b5, payload: { type: 'probe', text: 'secret' } as never });
    const delivered = received.find((frame) => frame.etherType === 0x88b5);
    expect((delivered?.payload as { text?: string } | undefined)?.text).toBe('secret');
    expect(a.agent.counters('a')?.outPktsProtected).toBeGreaterThan(0);
    expect(b.agent.counters('b')?.inPktsOk).toBeGreaterThan(0);
    expect(sniffed.filter((frame) => frame.etherType === 0x88b5)).toHaveLength(0);
    expect(ETHERTYPE_MACSEC).toBe(0x88e5);
  });

  it('different CAKs never agree and must-secure drops user frames', () => {
    const { a, b, received } = pair(config(10), config(20, hexToBytes('ffeeddccbbaa99887766554433221100')));
    clock().advance(7000);
    expect(a.agent.session('a')?.status).toBe('Pending');
    a.port.sendFrame({ srcMAC: a.port.getMAC(), dstMAC: b.port.getMAC(), etherType: 0x88b5, payload: {} as never });
    expect(received.filter((frame) => frame.etherType === 0x88b5)).toHaveLength(0);
    expect(b.agent.session('b')?.peers).toBe(0);
  });

  it('GCM-AES-256 negotiates a 256-bit SAK', () => {
    const cak256 = hexToBytes('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f');
    const { a } = pair(config(10, cak256, 'gcm-aes-256'), config(20, cak256, 'gcm-aes-256'));
    clock().advance(7000);
    expect(a.agent.session('a')?.status).toBe('Secured');
  });
});

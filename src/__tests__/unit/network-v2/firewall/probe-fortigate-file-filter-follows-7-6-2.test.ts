/*
 * Probe: `config file-filter profile` against the 7.6.2 capture (`fortios-7.6.2-utm3-capture.json`, lines 77-104) and the CLI reference 7.6.7.
 * Measured before: `set protocol http-get http-post` was accepted, words no FortiOS has, and `set protocol http` was refused; a rule blocked by
 * default where the real one is `log-only`; `protocol`, `direction` and `scan-archive-contents` were stored and never read; `password-protected`,
 * `extended-log` and `replacemsg-group` did not exist.
 * Discriminated on the previous commit: 6 of 8 fall. The 2 others: the witness (an executable over HTTP is blocked) and the encrypted archive, whose content nothing read before either.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { scanFileFilter, type InspectedFlow } from '@/network/devices/firewall/inspection/ContentInspector';
import type { FileFilterEntry, FileFilterProfile } from '@/network/devices/firewall/inspection/UtmProfiles';
import { bytesToBinaryString } from '@/crypto/encoding';
import { zlibCompress } from '@/network/rsyslog/Zlib';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

const RULE: FileFilterEntry = {
  id: 'r', protocols: ['http'], fileTypes: ['exe'], action: 'block', direction: 'any', passwordProtectedOnly: false,
};
const profile = (rule: Partial<FileFilterEntry> = {}, extra: Partial<FileFilterProfile> = {}): FileFilterProfile =>
  ({ name: 'FF', entries: [{ ...RULE, ...rule }], scanArchiveContents: true, log: true, ...extra });
const flow = (payload: string, protocol: InspectedFlow['protocol'] = 'http'): InspectedFlow =>
  ({ protocol, sourcePort: 40000, destinationPort: 80, payload });

function zip(content: string, options: { encrypted?: boolean; deflated?: boolean } = {}): string {
  const plain = Uint8Array.from(content, char => char.charCodeAt(0));
  const data = options.deflated ? zlibCompress(plain, 6).slice(2, -4) : plain;
  const header = new DataView(new ArrayBuffer(30));
  header.setUint32(0, 0x04034b50, true);
  header.setUint16(6, options.encrypted ? 1 : 0, true);
  header.setUint16(8, options.deflated ? 8 : 0, true);
  header.setUint32(18, data.length, true);
  header.setUint16(26, 1, true);
  return bytesToBinaryString(Uint8Array.from([...new Uint8Array(header.buffer), 0x61, ...data]));
}

describe('the criteria of a rule decide', () => {
  it('witness: an executable over HTTP is blocked', () => {
    expect(scanFileFilter(flow('MZ-program'), profile(), false).blocked).toBe(true);
  });

  it('the protocol', () => {
    expect(scanFileFilter(flow('MZ-program', 'ftp'), profile(), false).kind).toBe('clean');
    expect(scanFileFilter(flow('MZ-program', 'ftp'), profile({ protocols: ['ftp'] }), false).blocked).toBe(true);
  });

  it('the direction', () => {
    expect(scanFileFilter(flow('MZ-program'), profile({ direction: 'incoming' }), true).kind).toBe('clean');
    expect(scanFileFilter(flow('MZ-program'), profile({ direction: 'incoming' }), false).blocked).toBe(true);
    expect(scanFileFilter(flow('MZ-program'), profile({ direction: 'outgoing' }), true).blocked).toBe(true);
  });

  it('the password protection', () => {
    const rule = { fileTypes: ['zip'], passwordProtectedOnly: true };
    expect(scanFileFilter(flow(zip('hello')), profile(rule), false).kind).toBe('clean');
    expect(scanFileFilter(flow(zip('hello', { encrypted: true })), profile(rule), false).blocked).toBe(true);
  });

  it.each([false, true])('the content of an archive (deflated: %s)', (deflated) => {
    expect(scanFileFilter(flow(zip('MZ-program', { deflated })), profile(), false).fileType).toBe('exe');
    expect(scanFileFilter(flow(zip('MZ-program', { deflated })), profile({}, { scanArchiveContents: false }), false).kind).toBe('clean');
  });

  it('an encrypted archive hides its content', () => {
    expect(scanFileFilter(flow(zip('MZ-program', { encrypted: true })), profile(), false).kind).toBe('clean');
  });
});

describe('the vocabulary', () => {
  it('prints the defaults of the real box and refuses the invented protocols', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const out: string[] = [];
    for (const line of ['config file-filter profile', 'edit "ff"', 'config rules', 'edit "r"', 'set protocol http-get', 'show full-configuration']) {
      out.push(await fgt.executeCommand(line));
    }
    expect(out[4]).toContain("command parse error before 'http-get'");
    expect(out[5]).toContain('set protocol http ftp smtp imap pop3 cifs\n        set action log-only\n        set direction any\n        set password-protected any');
  });
});

import { fixedText, type BitToken } from './TcpdumpTokens';

export const GMPLS_ENCODINGS: Readonly<Record<number, string>> = {
  1: 'Packet', 2: 'Ethernet V2/DIX', 3: 'ANSI/ETSI PDH', 4: 'Reserved', 5: 'SDH ITU-T G.707/SONET ANSI T1.105', 6: 'Reserved', 7: 'Digital Wrapper',
  8: 'Lambda (photonic)', 9: 'Fiber', 10: 'Reserved', 11: 'FiberChannel',
};
export const GMPLS_SWITCHING: Readonly<Record<number, string>> = {
  1: 'Packet-Switch Capable-1', 2: 'Packet-Switch Capable-2', 3: 'Packet-Switch Capable-3', 4: 'Packet-Switch Capable-4',
  51: 'Layer-2 Switch Capable', 100: 'Time-Division-Multiplex', 150: 'Lambda-Switch Capable', 200: 'Fiber-Switch Capable',
};
export const GMPLS_TSC_INDICATIONS: Readonly<Record<number, string>> = { 0: 'Standard SONET/SDH', 1: 'Arbitrary SONET/SDH' };
export const GMPLS_PSC_FIRST = 1;
export const GMPLS_PSC_LAST = 4;
export const GMPLS_TSC = 100;
export const GMPLS_PAYLOADS: readonly string[] = [
  'Unknown', 'Reserved', 'Reserved', 'Reserved', 'Reserved', 'Asynchronous mapping of E4', 'Asynchronous mapping of DS3/T3',
  'Asynchronous mapping of E3', 'Bit synchronous mapping of E3', 'Byte synchronous mapping of E3', 'Asynchronous mapping of DS2/T2',
  'Bit synchronous mapping of DS2/T2', 'Reserved', 'Asynchronous mapping of E1', 'Byte synchronous mapping of E1',
  'Byte synchronous mapping of 31 * DS0', 'Asynchronous mapping of DS1/T1', 'Bit synchronous mapping of DS1/T1',
  'Byte synchronous mapping of DS1/T1', 'VC-11 in VC-12', 'Reserved', 'Reserved', 'DS1 SF Asynchronous', 'DS1 ESF Asynchronous',
  'DS3 M23 Asynchronous', 'DS3 C-Bit Parity Asynchronous', 'VT/LOVC', 'STS SPE/HOVC', 'POS - No Scrambling, 16 bit CRC',
  'POS - No Scrambling, 32 bit CRC', 'POS - Scrambling, 16 bit CRC', 'POS - Scrambling, 32 bit CRC', 'ATM mapping', 'Ethernet PHY',
  'SONET/SDH', 'Reserved (SONET deprecated)', 'Digital Wrapper', 'Lambda', 'ANSI/ETSI PDH', 'Reserved', 'Link Access Protocol SDH (X.85 and X.86)',
  'FDDI', 'DQDB (ETSI ETS 300 216)', 'FiberChannel-3 (Services)', 'HDLC', 'Ethernet V2/DIX (only)', 'Ethernet 802.3 (only)', 'G.709 ODUj',
  'G.709 OTUk(v)', 'CBR/CBRa', 'CBRb', 'BSOT', 'BSNT', 'IP/PPP (GFP)', 'Ethernet MAC (framed GFP)', 'Ethernet PHY (transparent GFP)', 'ESCON',
  'FICON', 'Fiber Channel',
];

export const GMPLS_LINK_PROTECTION: readonly BitToken[] = [
  [0x01, 'Extra Traffic'], [0x02, 'Unprotected'], [0x04, 'Shared'], [0x08, 'Dedicated 1:1'], [0x10, 'Dedicated 1+1'], [0x20, 'Enhanced'],
  [0x40, 'Reserved'], [0x80, 'Reserved'],
];

export const DIFFSERV_TE_BANDWIDTH_MODELS: Readonly<Record<number, string>> = { 0: 'Russian dolls', 1: 'Maximum allocation', 254: 'Maximum allocation with E-LSP support' };

export function megabitsPerSecond(bits: number): string {
  const value = new DataView(new ArrayBuffer(4));
  value.setUint32(0, bits >>> 0);
  const scaled = Math.fround(Math.fround(value.getFloat32(0) * 8) / 1000000);
  if (Number.isNaN(scaled)) return bits >>> 31 === 1 ? '-nan' : 'nan';
  if (!Number.isFinite(scaled)) return scaled < 0 ? '-inf' : 'inf';
  return fixedText(scaled, 3);
}

export const LMP_SERVICE_LINK_TYPES: Readonly<Record<number, string>> = { 5: 'SDH ITU-T G.707', 6: 'SONET ANSI T1.105' };
export const LMP_SERVICE_SIGNAL_SDH: Readonly<Record<number, string>> = { 5: 'VC-3', 6: 'VC-4', 7: 'STM-0', 8: 'STM-1', 9: 'STM-4', 10: 'STM-16', 11: 'STM-64', 12: 'STM-256' };
export const LMP_SERVICE_SIGNAL_SONET: Readonly<Record<number, string>> = {
  5: 'STS-1 SPE', 6: 'STS-3c SPE', 7: 'STS-1', 8: 'STM-3', 9: 'STM-12', 10: 'STM-48', 11: 'STM-192', 12: 'STM-768',
};

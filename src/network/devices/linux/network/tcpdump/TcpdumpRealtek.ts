const OPCODES: Readonly<Record<number, string>> = { 0: 'hello', 1: 'get', 2: 'set' };
import { Truncated } from './TcpdumpTruncated';

export function realtekText(bytes: readonly number[], source: string, destination: string, ether: (mac: string) => string): string {
  const u8 = (at: number): number => {
    if (at >= bytes.length) throw new Truncated();
    return bytes[at];
  };
  const be = (at: number, width: number): number => {
    let value = 0;
    for (let index = 0; index < width; index++) value = value * 256 + u8(at + index);
    return value;
  };
  const le = (at: number, width: number): number => {
    let value = 0;
    for (let index = width - 1; index >= 0; index--) value = value * 256 + u8(at + index);
    return value;
  };
  let text = `${source} > ${destination}, `;
  let name = 'rtl';
  try {
    const protocol = u8(0);
    if (protocol === 0x01) {
      name = 'rrcp';
      const operation = u8(1) & 0x7f;
      const reply = (u8(1) & 0x80) !== 0;
      text += `RRCP ${reply ? 'reply' : 'query'}: ${OPCODES[operation] ?? `unknown opcode (0x${operation.toString(16).padStart(2, '0')})`}`;
      const configuration = operation === 1 || operation === 2;
      if (configuration) text += ` addr=0x${le(4, 2).toString(16).padStart(4, '0')}, data=0x${le(6, 4).toString(16).padStart(8, '0')}`;
      text += `, auth=0x${be(2, 2).toString(16).padStart(4, '0')}`;
      if (operation === 0 && reply) {
        const mac = Array.from({ length: 6 }, (_, index) => u8(6 + index).toString(16).padStart(2, '0')).join(':');
        text += ` downlink_port=${u8(4)}, uplink_port=${u8(5)}, uplink_mac=${ether(mac)}, vendor_id=${be(14, 4).toString(16).padStart(8, '0')} ,chip_id=${be(12, 2).toString(16).padStart(4, '0')} `;
      } else if (configuration) {
        text += `, cookie=0x${be(14, 4).toString(16).padStart(8, '0')}${be(10, 4).toString(16).padStart(8, '0')} `;
      }
    } else if (protocol === 0x02) {
      text += 'REP';
    } else if (protocol === 0x03 || protocol === 0x23) {
      text += 'RLDP';
    } else if (protocol === 0x04) {
      text += 'Realtek 8-byte DSA tag';
    } else if ((protocol & 0xf0) === 0x90) {
      text += 'Realtek RTL8306 4-byte DSA tag';
    } else if ((protocol & 0xf0) === 0xa0) {
      text += 'Realtek RTL8366RB 4-byte DSA tag';
    } else {
      text += `Realtek unknown type 0x${protocol.toString(16).padStart(2, '0')}`;
    }
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return `${text} [|${name}]`;
  }
}

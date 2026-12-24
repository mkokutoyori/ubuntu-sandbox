import { AFNUM_INET, AFNUM_INET6, ADDRESS_FAMILY_NAMES } from './TcpdumpAf';
import { hexPrintLines, printableByte } from './TcpdumpHex';
import { ouiName } from './TcpdumpOui';
import { bitTokens, fixedText, ipv6Text, type BitToken } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const TRUNCATED = ' [|cfm]';
const TOO_SHORT = '\n\t\t packet is too short';
const COMMON_HEADER_BYTES = 4;
const CCM_BYTES = 70;
const CCM_NAMES_BYTES = 48;
const LTM_BYTES = 17;
const LTR_BYTES = 6;
const TLV_HEADER_BYTES = 3;
const MAC_BYTES = 6;

const OPCODE_CCM = 1;
const OPCODE_LTR = 4;
const OPCODE_LTM = 5;

const TLV_END = 0;
const TLV_SENDER_ID = 1;
const TLV_PORT_STATUS = 2;
const TLV_INTERFACE_STATUS = 3;
const TLV_PRIVATE = 31;

const MD_FORMAT_NONE = 1;
const MD_FORMAT_DNS = 2;
const MD_FORMAT_MAC = 3;
const MD_FORMAT_CHAR = 4;
const MA_FORMAT_CHAR = 2;

const CHASSIS_ID_MAC_ADDRESS = 4;
const CHASSIS_ID_NETWORK_ADDRESS = 5;

const OPCODES: Readonly<Record<number, string>> = {
  1: 'Continuity Check Message', 2: 'Loopback Reply', 3: 'Loopback Message', 4: 'Linktrace Reply', 5: 'Linktrace Message',
};
const CCM_INTERVAL_BASES = [0.0, Math.fround(0.003333), Math.fround(0.01), Math.fround(0.1), 1.0, 10.0, 60.0, 600.0];
const CCM_INTERVAL_MIN_MULTIPLIER = 3.25;
const CCM_INTERVAL_MAX_MULTIPLIER = 3.5;
const MD_NAME_FORMATS: Readonly<Record<number, string>> = {
  0: 'IEEE 802.1', 1: 'No MD Name present', 2: 'DNS string', 3: 'MAC + 16Bit Integer', 4: 'Character string',
};
const MA_NAME_FORMATS: Readonly<Record<number, string>> = {
  0: 'IEEE 802.1', 1: 'Primary VID', 2: 'Character string', 3: '16Bit Integer', 4: 'RFC2685 VPN-ID',
};
const LTM_FLAGS: readonly BitToken[] = [[0x80, 'Use Forwarding-DB only']];
const LTR_FLAGS: readonly BitToken[] = [[0x80, 'UseFDB Only'], [0x40, 'FwdYes'], [0x20, 'Terminal MEP']];
const REPLAY_ACTIONS: Readonly<Record<number, string>> = { 1: 'Exact Match', 2: 'Filtering DB', 3: 'MIP CCM DB' };
const TLV_NAMES: Readonly<Record<number, string>> = {
  0: 'End', 1: 'Sender ID', 2: 'Port status', 3: 'Interface status', 4: 'Data', 5: 'Reply Ingress', 6: 'Reply Egress', 31: 'Organization Specific',
};
const PORT_STATUSES: Readonly<Record<number, string>> = { 1: 'Blocked', 2: 'Up' };
const INTERFACE_STATUSES: Readonly<Record<number, string>> = {
  1: 'Up', 2: 'Down', 3: 'Testing', 5: 'Dormant', 6: 'not present', 7: 'lower Layer down',
};
const CHASSIS_ID_TYPES: Readonly<Record<number, string>> = {
  0: 'Reserved', 1: 'Chassis component', 2: 'Interface alias', 3: 'Port component', 4: 'MAC address', 5: 'Network address', 6: 'Interface name', 7: 'Locally assigned',
};

class TooShort extends Error {}
class Finished extends Error {}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly ether: (mac: string) => string, private readonly host: (address: string) => string) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private need(at: number, count: number): void {
    if (at + count > this.bytes.length) throw new Truncated();
  }

  private mac(at: number): string {
    return this.ether([0, 1, 2, 3, 4, 5].map((i) => hex(this.u8(at + i), 2)).join(':'));
  }

  private jnp(at: number, length: number): void {
    for (let i = 0; i < length; i++) {
      const byte = this.u8(at + i);
      if (byte === 0) break;
      this.out += printableByte(byte);
    }
  }

  private unknownData(at: number, ident: string, length: number): void {
    const available = Math.max(0, this.bytes.length - at);
    this.out += hexPrintLines(this.bytes.slice(at, at + Math.min(length, available)), ident);
  }

  private networkAddress(at: number, length: number): boolean {
    if (length < 1) {
      this.out += '\n\t  Network Address Type (invalid, no data';
      return false;
    }
    const type = this.u8(at);
    this.out += `\n\t  Network Address Type ${ADDRESS_FAMILY_NAMES[type] ?? 'Unknown'} (${type})`;
    if (type === AFNUM_INET) {
      if (length !== 1 + 4) {
        this.out += `(invalid IPv4 address length ${length - 1})`;
        return true;
      }
      this.need(at + 1, 4);
      this.out += `, ${this.host([0, 1, 2, 3].map((i) => this.u8(at + 1 + i)).join('.'))}`;
      return false;
    }
    if (type === AFNUM_INET6) {
      if (length !== 1 + 16) {
        this.out += `(invalid IPv6 address length ${length - 1})`;
        return true;
      }
      this.need(at + 1, 16);
      this.out += `, ${ipv6Text(this.bytes, at + 1)}`;
      return false;
    }
    return true;
  }

  print(length: number, verbose: number): void {
    try {
      this.message(length, verbose);
    } catch (error) {
      if (error instanceof Finished) return;
      if (error instanceof TooShort) this.out += TOO_SHORT;
      else if (error instanceof Truncated) this.out += TRUNCATED;
      else throw error;
    }
  }

  private message(length: number, verbose: number): void {
    if (length < COMMON_HEADER_BYTES) throw new TooShort();
    this.need(0, COMMON_HEADER_BYTES);
    const levelAndVersion = this.u8(0);
    const version = levelAndVersion & 0x1f;
    if (version !== 0) {
      this.out += `CFMv${version} not supported, length ${length}`;
      throw new Finished();
    }
    const opcode = this.u8(1);
    this.out += `CFMv${version} ${OPCODES[opcode] ?? `unknown (${opcode})`}, MD Level ${(levelAndVersion & 0xe0) >> 5}, length ${length}`;
    if (verbose < 1) throw new Finished();
    const flags = this.u8(2);
    const firstTlvOffset = this.u8(3);
    this.out += `\n\tFirst TLV offset ${firstTlvOffset}`;
    let tptr = COMMON_HEADER_BYTES;
    let tlen = length - COMMON_HEADER_BYTES;
    if (firstTlvOffset > tlen) {
      this.out += ` (too large, must be <= ${tlen})`;
      throw new Finished();
    }
    if (opcode === OPCODE_CCM) this.ccm(tptr, tlen, firstTlvOffset, flags);
    else if (opcode === OPCODE_LTM) this.ltm(tptr, tlen, firstTlvOffset, flags);
    else if (opcode === OPCODE_LTR) this.ltr(tptr, tlen, firstTlvOffset, flags);
    else this.unknownData(tptr, '\n\t  ', tlen - firstTlvOffset);
    tptr += firstTlvOffset;
    tlen -= firstTlvOffset;
    this.tlvs(tptr, tlen, verbose);
  }

  private ccm(tptr: number, tlen: number, firstTlvOffset: number, flags: number): void {
    if (firstTlvOffset < CCM_BYTES) {
      this.out += ` (too small 1, must be >= ${CCM_BYTES})`;
      throw new Finished();
    }
    if (tlen < CCM_BYTES) throw new TooShort();
    this.need(tptr, CCM_BYTES);
    const interval = flags & 0x07;
    this.out += `, Flags [CCM Interval ${interval}${flags & 0x80 ? ', RDI' : ''}]`;
    if (interval) {
      const base = CCM_INTERVAL_BASES[interval];
      this.out += `\n\t  CCM Interval ${fixedText(base, 3)}s, min CCM Lifetime ${fixedText(base * CCM_INTERVAL_MIN_MULTIPLIER, 3)}s, max CCM Lifetime ${fixedText(base * CCM_INTERVAL_MAX_MULTIPLIER, 3)}s`;
    }
    this.out += `\n\t  Sequence Number 0x${hex(this.u32(tptr), 8)}, MA-End-Point-ID 0x${hex(this.u16(tptr + 4), 4)}`;
    let names = tptr + 6;
    let remaining = CCM_NAMES_BYTES;
    const mdFormat = this.u8(names);
    names++;
    remaining--;
    if (mdFormat !== MD_FORMAT_NONE) {
      const mdLength = this.u8(names);
      names++;
      remaining--;
      this.out += `\n\t  MD Name Format ${MD_NAME_FORMATS[mdFormat] ?? 'Unknown'} (${mdFormat}), MD Name length ${mdLength}`;
      if (mdLength > remaining - 3) {
        this.out += ` (too large, must be <= ${remaining - 2})`;
        throw new Finished();
      }
      this.out += '\n\t  MD Name: ';
      if (mdFormat === MD_FORMAT_DNS || mdFormat === MD_FORMAT_CHAR) this.jnp(names, mdLength);
      else if (mdFormat === MD_FORMAT_MAC) this.out += mdLength === MAC_BYTES ? `\n\t  MAC ${this.mac(names)}` : '\n\t  MAC (length invalid)';
      else this.unknownData(names, '\n\t    ', mdLength);
      names += mdLength;
      remaining -= mdLength;
    } else {
      this.out += `\n\t  MD Name Format ${MD_NAME_FORMATS[mdFormat] ?? 'Unknown'} (${mdFormat})`;
    }
    const maFormat = this.u8(names);
    names++;
    remaining--;
    const maLength = this.u8(names);
    names++;
    remaining--;
    this.out += `\n\t  MA Name-Format ${MA_NAME_FORMATS[maFormat] ?? 'Unknown'} (${maFormat}), MA name length ${maLength}`;
    if (maLength > remaining) {
      this.out += ` (too large, must be <= ${remaining})`;
      throw new Finished();
    }
    this.out += '\n\t  MA Name: ';
    if (maFormat === MA_FORMAT_CHAR) this.jnp(names, maLength);
    else this.unknownData(names, '\n\t    ', maLength);
  }

  private ltm(tptr: number, tlen: number, firstTlvOffset: number, flags: number): void {
    if (firstTlvOffset < LTM_BYTES) {
      this.out += ` (too small 4, must be >= ${LTM_BYTES})`;
      throw new Finished();
    }
    if (tlen < LTM_BYTES) throw new TooShort();
    this.need(tptr, LTM_BYTES);
    this.out += `, Flags [${bitTokens(LTM_FLAGS, flags, 'none')}]`;
    this.out += `\n\t  Transaction-ID 0x${hex(this.u32(tptr), 8)}, ttl ${this.u8(tptr + 4)}`;
    this.out += `\n\t  Original-MAC ${this.mac(tptr + 5)}, Target-MAC ${this.mac(tptr + 11)}`;
  }

  private ltr(tptr: number, tlen: number, firstTlvOffset: number, flags: number): void {
    if (firstTlvOffset < LTR_BYTES) {
      this.out += ` (too small 5, must be >= ${LTR_BYTES})`;
      throw new Finished();
    }
    if (tlen < LTR_BYTES) throw new TooShort();
    this.need(tptr, LTR_BYTES);
    this.out += `, Flags [${bitTokens(LTR_FLAGS, flags, 'none')}]`;
    this.out += `\n\t  Transaction-ID 0x${hex(this.u32(tptr), 8)}, ttl ${this.u8(tptr + 4)}`;
    const action = this.u8(tptr + 5);
    this.out += `\n\t  Replay-Action ${REPLAY_ACTIONS[action] ?? 'Unknown'} (${action})`;
  }

  private tlvs(start: number, remaining: number, verbose: number): void {
    let tptr = start;
    let tlen = remaining;
    while (tlen > 0) {
      const type = this.u8(tptr);
      this.out += `\n\t${TLV_NAMES[type] ?? 'Unknown'} TLV (0x${hex(type, 2)})`;
      if (type === TLV_END) throw new Finished();
      if (tlen < TLV_HEADER_BYTES) throw new TooShort();
      this.need(tptr, TLV_HEADER_BYTES);
      let tlvLength = this.u16(tptr + 1);
      this.out += `, length ${tlvLength}`;
      tptr += TLV_HEADER_BYTES;
      tlen -= TLV_HEADER_BYTES;
      const tlvStart = tptr;
      if (tlen < tlvLength) throw new TooShort();
      this.need(tptr, tlvLength);
      let hexdump = false;
      let skipDump = false;
      if (type === TLV_PORT_STATUS || type === TLV_INTERFACE_STATUS) {
        if (tlvLength < 1) {
          this.out += ' (too short, must be >= 1)';
          throw new Finished();
        }
        const names = type === TLV_PORT_STATUS ? PORT_STATUSES : INTERFACE_STATUSES;
        this.out += `, Status: ${names[this.u8(tptr)] ?? 'Unknown'} (${this.u8(tptr)})`;
      } else if (type === TLV_PRIVATE) {
        if (tlvLength < 4) {
          this.out += ' (too short, must be >= 4)';
          throw new Finished();
        }
        const oui = (this.u8(tptr) << 16) | (this.u8(tptr + 1) << 8) | this.u8(tptr + 2);
        this.out += `, Vendor: ${ouiName(oui) ?? 'Unknown'} (${oui}), Sub-Type ${this.u8(tptr + 3)}`;
        hexdump = true;
      } else if (type === TLV_SENDER_ID) {
        const state = { tptr, tlen, tlvLength, hexdump: false, skipDump: false };
        this.senderId(state);
        ({ tptr, tlen, tlvLength, hexdump, skipDump } = state);
      } else {
        hexdump = true;
      }
      if (!skipDump && (hexdump || verbose > 1)) this.unknownData(tlvStart, '\n\t  ', tlvLength);
      tptr += tlvLength;
      tlen -= tlvLength;
    }
  }

  private senderId(state: { tptr: number; tlen: number; tlvLength: number; hexdump: boolean; skipDump: boolean }): void {
    if (state.tlvLength < 1) {
      this.out += ' (too short, must be >= 1)';
      state.skipDump = true;
      return;
    }
    const chassisLength = this.u8(state.tptr);
    state.tptr++;
    state.tlen--;
    state.tlvLength--;
    if (chassisLength) {
      if (state.tlvLength < 1) {
        this.out += '\n\t  (TLV too short)';
        state.skipDump = true;
        return;
      }
      const chassisType = this.u8(state.tptr);
      state.tlvLength--;
      this.out += `\n\t  Chassis-ID Type ${CHASSIS_ID_TYPES[chassisType] ?? 'Unknown'} (${chassisType}), Chassis-ID length ${chassisLength}`;
      if (state.tlvLength < chassisLength) {
        this.out += '\n\t  (TLV too short)';
        state.skipDump = true;
        return;
      }
      if (chassisType === CHASSIS_ID_MAC_ADDRESS) {
        if (chassisLength !== MAC_BYTES) {
          this.out += ' (invalid MAC address length)';
          state.hexdump = true;
        } else {
          this.out += `\n\t  MAC ${this.mac(state.tptr + 1)}`;
        }
      } else if (chassisType === CHASSIS_ID_NETWORK_ADDRESS) {
        state.hexdump = this.networkAddress(state.tptr + 1, chassisLength) || state.hexdump;
      } else if (chassisType >= 1 && chassisType <= 7) {
        this.jnp(state.tptr + 1, chassisLength);
      } else {
        state.hexdump = true;
      }
      state.tlvLength -= chassisLength;
      state.tptr += 1 + chassisLength;
      state.tlen -= 1 + chassisLength;
    }
    if (state.tlvLength === 0) return;
    let managementLength = this.u8(state.tptr);
    state.tptr++;
    state.tlen--;
    state.tlvLength--;
    this.out += `\n\t  Management Address Domain Length ${managementLength}`;
    if (!managementLength) return;
    if (state.tlvLength < managementLength) {
      this.out += '\n\t  (TLV too short)';
      state.skipDump = true;
      return;
    }
    state.tlvLength -= managementLength;
    this.need(state.tptr, managementLength);
    this.out += hexPrintLines(this.bytes.slice(state.tptr, state.tptr + managementLength), '\n\t  Management Address Domain: ');
    state.tptr += managementLength;
    state.tlen -= managementLength;
    if (state.tlvLength < 1) {
      this.out += ' (Management Address Length is missing)';
      state.hexdump = true;
      return;
    }
    managementLength = this.u8(state.tptr);
    state.tptr++;
    state.tlen--;
    state.tlvLength--;
    this.out += `\n\t  Management Address Length ${managementLength}`;
    if (!managementLength) return;
    if (state.tlvLength < managementLength) {
      this.out += '\n\t  (TLV too short)';
      throw new Finished();
    }
    state.tlvLength -= managementLength;
    this.need(state.tptr, managementLength);
    this.out += hexPrintLines(this.bytes.slice(state.tptr, state.tptr + managementLength), '\n\t  Management Address: ');
    state.tptr += managementLength;
    state.tlen -= managementLength;
  }
}

export function cfmText(bytes: readonly number[], length: number, verbose: number, ether: (mac: string) => string, host: (address: string) => string): string {
  const printer = new Printer(bytes, ether, host);
  printer.print(length, verbose);
  return printer.out;
}

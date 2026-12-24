import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';
import { COMMAND_NAMES, FRAME_TYPES, HEADER_IE_NAMES, MLME_LONG_NAMES, MLME_SHORT_NAMES, PAYLOAD_IE_NAMES } from './Tcpdump802154Tables';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export interface Ieee802154Meta {
  readonly bytes: readonly number[];
  readonly tap: boolean;
}

const ADDRESS_NONE = 0;
const ADDRESS_RESERVED = 1;
const ADDRESS_SHORT = 2;
const ADDRESS_LONG = 3;

function bit(value: number, index: number): boolean {
  return ((value >>> index) & 1) === 1;
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function reverseBits8(value: number): number {
  let y = value & 0xff;
  y = ((y & 0xaa) >> 1) | ((y & 0x55) << 1);
  y = ((y & 0xcc) >> 2) | ((y & 0x33) << 2);
  return ((y & 0xf0) >> 4) | ((y & 0x0f) << 4);
}

function crc16(data: readonly number[], length: number): number {
  let crc = 0;
  for (let index = 0; index < length; index++) {
    const y = reverseBits8(data[index]);
    let x = ((crc >> 8) ^ y) & 0xff;
    x ^= x >> 4;
    crc = (((crc << 8) & 0xffff) ^ ((x << 12) & 0xffff) ^ ((x << 5) & 0xffff) ^ x) & 0xffff;
  }
  crc = ((crc & 0xaaaa) >> 1) | ((crc & 0x5555) << 1);
  crc = ((crc & 0xcccc) >> 2) | ((crc & 0x3333) << 2);
  crc = ((crc & 0xf0f0) >> 4) | ((crc & 0x0f0f) << 4);
  return ((crc & 0xff00) >> 8) | ((crc & 0x00ff) << 8);
}

function reverse32(value: number): number {
  let x = value >>> 0;
  x = (((x & 0x55555555) << 1) | ((x >>> 1) & 0x55555555)) >>> 0;
  x = (((x & 0x33333333) << 2) | ((x >>> 2) & 0x33333333)) >>> 0;
  x = (((x & 0x0f0f0f0f) << 4) | ((x >>> 4) & 0x0f0f0f0f)) >>> 0;
  return (((x << 24) | ((x & 0xff00) << 8) | ((x >>> 8) & 0xff00) | (x >>> 24)) >>> 0);
}

function crc32(data: readonly number[], length: number): number {
  let crc = 0;
  for (let index = 0; index < length; index++) {
    let byte = reverse32(data[index]);
    for (let b = 0; b <= 7; b++) {
      crc = ((crc ^ byte) | 0) < 0 ? (((crc << 1) ^ 0x04c11db7) >>> 0) : ((crc << 1) >>> 0);
      byte = (byte << 1) >>> 0;
    }
  }
  return reverse32(crc);
}

function addressLength(mode: number): number {
  if (mode === ADDRESS_NONE) return 0;
  if (mode === ADDRESS_RESERVED) return -1;
  return mode === ADDRESS_SHORT ? 2 : 8;
}

class Printer {
  out = '';
  private readonly verbose: number;
  private readonly suppressDefault: boolean;

  aborted = false;
  handled = false;
  private readonly caplen: number;

  constructor(private readonly data: readonly number[], opt: Pick<TcpdumpOptions, 'verbose' | 'hex'>, caplen: number = data.length) {
    this.caplen = caplen;
    this.verbose = opt.verbose;
    this.suppressDefault = opt.hex === 'hex' || opt.hex === 'hexascii';
  }

  private u8(at: number): number {
    if (at < 0 || at >= this.data.length) throw new LongjmpTruncated();
    return this.data[at];
  }

  private le(at: number, width: number): number {
    let value = 0;
    for (let index = width - 1; index >= 0; index--) value = value * 256 + this.u8(at + index);
    return value;
  }

  private print(text: string): void {
    this.out += text;
  }

  private truncated(): void {
    this.print(' [|802.15.4]');
  }

  private address(at: number, length: number): void {
    if (length === 0) this.print('none');
    else if (length === 2) this.print(hex(this.le(at, 2), 4));
    else if (length === 8) this.print(Array.from({ length: 8 }, (_, index) => hex(this.u8(at + 7 - index), 2)).join(':'));
  }

  private bytesText(at: number, count: number): string {
    let text = '';
    for (let index = 0; index < count; index++) text += `${hex(this.u8(at + index), 2)} `;
    return text;
  }

  private defaultPrint(at: number, length: number): void {
    if (this.suppressDefault || length <= 0) return;
    for (let index = 0; index < length; index++) this.u8(at + index);
    this.print(hexAndAsciiLines(this.data.slice(at, at + length), '\n\t'));
  }

  private superframe(ss: number): void {
    if (this.verbose < 1) return;
    this.print(`\n\tBeacon order = ${ss & 0xf}, Superframe order = ${(ss >> 4) & 0xf}, `);
    this.print(`Final CAP Slot = ${(ss >> 8) & 0xf}`);
    if (bit(ss, 12)) this.print(', BLE enabled');
    if (bit(ss, 14)) this.print(', PAN Coordinator');
    if (bit(ss, 15)) this.print(', Association Permit');
  }

  private gtsInfo(at: number, length: number): number {
    const specification = this.u8(at);
    const count = specification & 0x7;
    if (count === 0) {
      if (this.verbose > 0) this.print(`\n\tGTS Descriptor Count = ${count}, `);
      return 1;
    }
    const size = 1 + 1 + count * 3;
    if (length < size) {
      this.print(' [ERROR: Truncated GTS Info List]');
      return -1;
    }
    if (this.verbose < 2) return size;
    this.print(`GTS Descriptor Count = ${count}, `);
    this.print(`GTS Directions Mask = ${hex(this.u8(at + 1) & 0x7f, 2)}, [ `);
    for (let index = 0; index < count; index++) {
      this.print('[ ');
      this.address(at + 2 + index * 3, 2);
      this.print(`, Start slot = ${this.u8(at + 2 + index * 3 + 1) & 0x0f}, Length = ${(this.u8(at + 2 + index * 3 + 1) >> 4) & 0x0f} ] `);
    }
    this.print(']');
    return size;
  }

  private pendingAddresses(at: number, length: number): number {
    const pas = this.u8(at);
    const shortCount = pas & 0x7;
    const extendedCount = (pas >> 4) & 0x7;
    const size = (1 + shortCount * 2 + extendedCount * 8) & 0xff;
    if (this.verbose > 0) this.print(`\n\tPending address list, # short addresses = ${shortCount}, # extended addresses = ${extendedCount}`);
    if (length < size) {
      this.print(' [ERROR: Pending address list truncated]');
      return -1;
    }
    if (this.verbose < 2) return size;
    if (shortCount !== 0) {
      this.print(', Short address list = [ ');
      for (let index = 0; index < shortCount; index++) {
        this.address(at + 1 + index * 2, 2);
        this.print(' ');
      }
      this.print(']');
    }
    if (extendedCount !== 0) {
      this.print(', Extended address list = [ ');
      for (let index = 0; index < extendedCount; index++) {
        this.address(at + 1 + shortCount * 2 + index * 8, 8);
        this.print(' ');
      }
      this.print(']');
    }
    return size;
  }

  private headerIe(at: number, length: number, elementId: number): void {
    switch (elementId) {
      case 0x00:
        if (length < 3) this.print('[ERROR: Vendor OUI missing]');
        else {
          this.print(`OUI = 0x${hex(this.u8(at), 2)}${hex(this.u8(at + 1), 2)}${hex(this.u8(at + 2), 2)}, `);
          this.print(`Data = ${this.bytesText(at + 3, length - 3)}`);
        }
        break;
      case 0x1a:
        if (length < 4) this.print('[ERROR: Truncated CSL IE]');
        else {
          this.print(`CSL Phase = ${this.le(at, 2)}, CSL Period = ${this.le(at + 2, 2)}`);
          if (length >= 6) this.print(`, Rendezvous time = ${this.le(at + 4, 2)}`);
          if (length !== 4 && length !== 6) this.print(' [ERROR: CSL IE length wrong]');
        }
        break;
      case 0x1b:
        if (length < 4) this.print('[ERROR: Truncated RIT IE]');
        else this.print(`Time to First Listen = ${this.u8(at)}, # of Repeat Listen = ${this.u8(at + 1)}, Repeat Listen Interval = ${this.le(at + 2, 2)}`);
        break;
      case 0x1c:
      case 0x21:
        this.dsmePanDescriptor(at, length, elementId);
        break;
      case 0x1d:
        if (length !== 4) this.print('[ERROR: Length != 2]');
        else this.print(`Rendezvous time = ${this.le(at, 2)}, Wake-up Interval = ${this.le(at + 2, 2)}`);
        break;
      case 0x1e:
        if (length !== 2) this.print('[ERROR: Length != 2]');
        else {
          const value = this.le(at, 2);
          if ((value & 0x8000) !== 0) this.print('Negative ');
          const magnitude = value & 0xfff;
          this.print(`Ack time correction = ${magnitude >= 0x800 ? magnitude - 0x1000 : magnitude}, `);
        }
        break;
      default:
        this.print(`IE Data = ${this.bytesText(at, length)}`);
        break;
    }
  }

  private dsmePanDescriptor(at: number, length: number, elementId: number): void {
    if (length < 2) {
      this.print('[ERROR: Truncated DSME PAN IE]');
      return;
    }
    let hoppingPresent = false;
    let ss = this.le(at, 2);
    this.superframe(ss);
    if (length < 3) {
      this.print('[ERROR: Truncated before pending addresses field]');
      return;
    }
    let ptr = 2;
    const pending = this.pendingAddresses(at + ptr, length - ptr);
    if (pending < 0) return;
    ptr += pending;
    if (elementId === 0x21) {
      if (length < ptr + 2) {
        this.print('[ERROR: Truncated before DSME Superframe Specification]');
        return;
      }
      ss = this.le(at + ptr, 2);
      ptr += 2;
      this.print(`Multi-superframe Order = ${ss & 0xff}`);
      this.print(`, ${(ss & 0x100) !== 0 ? 'Channel hopping mode' : 'Channel adaptation mode'}`);
      if ((ss & 0x400) !== 0) this.print(', CAP reduction enabled');
      if ((ss & 0x800) !== 0) this.print(', Deferred beacon enabled');
      if ((ss & 0x1000) !== 0) {
        this.print(', Hopping Sequence Present');
        hoppingPresent = true;
      }
    } else {
      if (length < ptr + 1) {
        this.print('[ERROR: Truncated before DSME Superframe Specification]');
        return;
      }
      ss = this.u8(at + ptr);
      ptr += 1;
      this.print(`Multi-superframe Order = ${ss & 0x0f}`);
      this.print(`, ${(ss & 0x10) !== 0 ? 'Channel hopping mode' : 'Channel adaptation mode'}`);
      if ((ss & 0x40) !== 0) this.print(', CAP reduction enabled');
      if ((ss & 0x80) !== 0) this.print(', Deferred beacon enabled');
    }
    if (length < ptr + 8) {
      this.print(' [ERROR: Truncated before Time synchronization specification]');
      return;
    }
    this.print(`Beacon timestamp = ${this.le(at + ptr, 6)}, offset = ${this.le(at + ptr + 6, 2)}`);
    ptr += 8;
    if (length < ptr + 4) {
      this.print(' [ERROR: Truncated before Beacon Bitmap]');
      return;
    }
    let count = this.le(at + ptr + 2, 2);
    this.print(`SD Index = ${this.le(at + ptr, 2)}, Bitmap len = ${count}, `);
    ptr += 4;
    if (length < ptr + count) {
      this.print(' [ERROR: Truncated in SD bitmap]');
      return;
    }
    this.print(' SD Bitmap = ');
    this.print(this.bytesText(at + ptr, count));
    ptr += count;
    if (length < ptr + 5) {
      this.print(' [ERROR: Truncated before Channel hopping specification]');
      return;
    }
    count = this.le(at + ptr + 4, 2);
    this.print(`Hopping Seq ID = ${this.u8(at + ptr)}, PAN Coordinator BSN = ${this.u8(at + ptr + 1)}, Channel offset = ${this.le(at + ptr + 2, 2)}, Bitmap length = ${count}, `);
    ptr += 5;
    if (length < ptr + count) {
      this.print(' [ERROR: Truncated in Channel offset bitmap]');
      return;
    }
    this.print(' Channel offset bitmap = ');
    this.print(this.bytesText(at + ptr, count));
    ptr += count;
    if (hoppingPresent) {
      if (length < ptr + 1) {
        this.print(' [ERROR: Truncated in Hopping Sequence length]');
        return;
      }
      count = this.u8(at + ptr);
      ptr += 1;
      this.print(`Hopping Seq length = ${count} [ `);
      if (length < ptr + count * 2) {
        this.print(' [ERROR: Truncated in Channel offset bitmap]');
        return;
      }
      for (let index = 0; index < count; index++) this.print(`${hex(this.le(at + ptr + index * 2, 2), 2)} `);
      this.print(']');
    }
  }

  private headerIeList(at: number, length: number): { consumed: number; payloadPresent: boolean } | null {
    let consumed = 0;
    let position = at;
    let remaining = length;
    do {
      if (remaining < 2) {
        this.print('[ERROR: Truncated header IE]');
        return null;
      }
      const ie = this.le(position, 2);
      if (bit(ie, 15)) this.print('[ERROR: Header IE with type 1] ');
      const ieLength = ie & 0x7f;
      const elementId = (ie >> 7) & 0xff;
      if (elementId > 127) this.print(`Reserved Element ID ${hex(elementId, 2)}, length = ${ieLength} `);
      else if (ieLength === 0) this.print(`\n\t${HEADER_IE_NAMES[elementId]} [`);
      else this.print(`\n\t${HEADER_IE_NAMES[elementId]} [ length = ${ieLength}, `);
      if (remaining < 2 + ieLength) {
        this.print('[ERROR: Truncated IE data]');
        return null;
      }
      position += 2;
      if (this.verbose > 3 && ieLength !== 0) this.headerIe(position, ieLength, elementId);
      else if (ieLength !== 0) this.print(`IE Data = ${this.bytesText(position, ieLength)}`);
      this.print('] ');
      consumed += 2 + ieLength;
      position += ieLength;
      remaining -= 2 + ieLength;
      if (elementId === 0x7e) return { consumed, payloadPresent: true };
      if (elementId === 0x7f) return { consumed, payloadPresent: false };
    } while (remaining !== 0);
    return { consumed, payloadPresent: false };
  }

  private mlmeIe(at: number, length: number, subId: number): void {
    let position = at;
    let remaining = length;
    switch (subId) {
      case 0x08:
        if (remaining < 3) this.print('[ERROR: Vendor OUI missing]');
        else {
          this.print(`OUI = 0x${hex(this.u8(position), 2)}${hex(this.u8(position + 1), 2)}${hex(this.u8(position + 2), 2)}, `);
          this.print(`Data = ${this.bytesText(position + 3, remaining - 3)}`);
        }
        break;
      case 0x09:
        if (remaining < 1) this.print('[ERROR: Hopping sequence ID missing]');
        else if (remaining === 1) this.print(`Hopping Sequence ID = ${this.u8(position)}`);
        else this.channelHopping(position, remaining);
        break;
      case 0x1a:
        if (remaining < 6) this.print('[ERROR: Length != 6]');
        this.print(`ASN = ${hex(this.le(position, 5), 10)}, Join Metric = ${this.u8(position + 5)} `);
        break;
      case 0x1b: {
        if (remaining < 1) {
          this.print('[ERROR: Truncated IE]');
          break;
        }
        const slotframes = this.u8(position);
        this.print(`Slotframes = ${slotframes} `);
        let offset = 1;
        for (let index = 0; index < slotframes; index++) {
          if (remaining < offset + 4) {
            this.print('[ERROR: Truncated IE before slotframes]');
            break;
          }
          const links = this.u8(position + offset + 3);
          this.print(`\n\t\t\t[ Handle ${this.u8(position + offset)}, size = ${this.le(position + offset + 1, 2)}, links = ${links} `);
          offset += 4;
          for (let link = 0; link < links; link++) {
            if (remaining < offset + 5) {
              this.print('[ERROR: Truncated IE links]');
              break;
            }
            const options = this.u8(position + offset + 4);
            this.print(`\n\t\t\t\t[ Timeslot =  ${this.le(position + offset, 2)}, Offset = ${this.le(position + offset + 2, 2)}, Options = `);
            if ((options & 0x1) !== 0) this.print('TX ');
            if ((options & 0x2) !== 0) this.print('RX ');
            if ((options & 0x4) !== 0) this.print('Shared ');
            if ((options & 0x8) !== 0) this.print('Timekeeping ');
            if ((options & 0x10) !== 0) this.print('Priority ');
            offset += 5;
            this.print('] ');
          }
          this.print('] ');
        }
        break;
      }
      case 0x1c:
        if (remaining === 1) this.print(`Time slot ID = ${this.u8(position)} `);
        else if (remaining === 25 || remaining === 27) {
          const wide = remaining === 27;
          const fields = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19].map((offset) => this.le(position + offset, 2));
          const maxTx = wide ? this.le(position + 21, 3) : this.le(position + 21, 2);
          const slotLength = wide ? this.le(position + 24, 3) : this.le(position + 23, 2);
          this.print(`Time slot ID = ${this.u8(position)}, CCA Offset = ${fields[0]}, CCA = ${fields[1]}, TX Offset = ${fields[2]}, RX Offset = ${fields[3]}, RX Ack Delay = ${fields[4]}, TX Ack Delay = ${fields[5]}, RX Wait = ${fields[6]}, Ack Wait = ${fields[7]}, RX TX = ${fields[8]}, Max Ack = ${fields[9]}, Max TX = ${maxTx}, Time slot Length = ${slotLength} `);
        } else {
          this.print('[ERROR: Length not 1, 25, or 27]');
          this.print(`\n\t\t\tIE Data = ${this.bytesText(position, remaining)}`);
        }
        break;
      default:
        this.print(`IE Data = ${this.bytesText(position, remaining)}`);
        break;
    }
    position += 0;
    remaining += 0;
  }

  private channelHopping(at: number, length: number): void {
    let position = at;
    let remaining = length;
    this.print(`Hopping Sequence ID = ${this.u8(position)}`);
    position += 1;
    remaining -= 1;
    if (remaining < 7) {
      this.print('[ERROR: IE truncated]');
      return;
    }
    const channelPage = this.u8(position);
    const channels = this.le(position + 1, 2);
    this.print(`Channel Page = ${channelPage}, Number of Channels = ${channels}, `);
    this.print(`Phy Configuration = 0x${hex(this.le(position + 3, 4), 8)}, `);
    position += 7;
    remaining -= 7;
    if (channelPage === 9 || channelPage === 10) {
      const size = Math.floor((channels + 7) / 8);
      if (remaining < size) {
        this.print('[ERROR: IE truncated]');
        return;
      }
      this.print('Extended bitmap = 0x');
      for (let index = 0; index < size; index++) this.print(hex(this.u8(position + index), 2));
      this.print(', ');
      position += size;
      remaining -= size;
    }
    if (remaining < 2) {
      this.print('[ERROR: IE truncated]');
      return;
    }
    const sequence = this.le(position, 2);
    position += 2;
    remaining -= 2;
    this.print(`Hopping Seq length = ${sequence} [ `);
    if (remaining < sequence * 2) {
      this.print(' [ERROR: IE truncated]');
      return;
    }
    for (let index = 0; index < sequence; index++) this.print(`${hex(this.le(position + index * 2, 2), 2)} `);
    this.print(']');
    position += sequence * 2;
    remaining -= sequence * 2;
    if (remaining < 2) {
      this.print('[ERROR: IE truncated]');
      return;
    }
    this.print(`Current hop = ${this.le(position, 2)}`);
  }

  private mlmeIeList(at: number, length: number): void {
    let position = at;
    let remaining = length;
    do {
      if (remaining < 2) {
        this.print('[ERROR: Truncated MLME IE]');
        return;
      }
      const ie = this.le(position, 2);
      const long = bit(ie, 15);
      const subLength = long ? ie & 0x3ff : ie & 0xff;
      const subId = long ? (ie >> 11) & 0x0f : (ie >> 8) & 0x7f;
      position += 2;
      this.print(`\n\t\t${long ? MLME_LONG_NAMES[subId] : MLME_SHORT_NAMES[subId]} [ length = ${subLength}, `);
      if (remaining < 2 + subLength) {
        this.print('[ERROR: Truncated IE data]');
        return;
      }
      if (subLength !== 0) {
        if (this.verbose > 3) this.mlmeIe(position, subLength, subId);
        else if (this.verbose > 2) this.print(`IE Data = ${this.bytesText(position, subLength)}`);
      }
      this.print('] ');
      position += subLength;
      remaining -= 2 + subLength;
    } while (remaining > 0);
  }

  private multiplexedIe(at: number, length: number): void {
    if (length < 1) {
      this.print('[ERROR: Transaction control byte missing]');
      return;
    }
    const control = this.u8(at);
    const transferType = control & 0x7;
    const tid = control >> 3;
    let dataStart = 0;
    switch (transferType) {
      case 0x00:
      case 0x01:
        this.print(`Type = Full upper layer fragment${transferType === 0x01 ? ' with small Multiplex ID' : ''}, `);
        if (transferType === 0x00) {
          if (length < 3) {
            this.print('[ERROR: Multiplex ID missing]');
            return;
          }
          dataStart = 3;
          this.print(`tid = 0x${hex(tid, 2)}, Multiplex ID = 0x${hex(this.le(at + 1, 2), 4)}, `);
        } else {
          dataStart = 1;
          this.print(`Multiplex ID = 0x${hex(tid, 4)}, `);
        }
        break;
      case 0x02:
      case 0x04: {
        if (length < 2) {
          this.print('[ERROR: fragment number missing]');
          return;
        }
        const fragment = this.u8(at + 1);
        const kind = transferType === 0x02 ? (fragment === 0 ? 'First fragment' : 'Middle fragment') : 'Last fragment';
        this.print(`Type = ${kind}, tid = 0x${hex(tid, 2)}, fragment = 0x${hex(fragment, 2)}, `);
        dataStart = 2;
        if (fragment === 0) {
          if (length < 6) {
            this.print('[ERROR: Total upper layer size or multiplex ID missing]');
            return;
          }
          this.print(`Total upper layer size = 0x${hex(this.le(at + 2, 2), 4)}, Multiplex ID = 0x${hex(this.le(at + 4, 2), 4)}, `);
          dataStart = 6;
        }
        break;
      }
      case 0x06:
        if (length === 1) this.print(`Type = Abort, tid = 0x${hex(tid, 2)}, no max size given`);
        else if (length === 3) this.print(`Type = Abort, tid = 0x${hex(tid, 2)}, max size = 0x${hex(this.le(at + 1, 2), 4)}`);
        else {
          this.print(`Type = Abort, tid = 0x${hex(tid, 2)}, invalid length = ${length} (not 1 or 3)`);
          this.print(`Abort data = ${this.bytesText(at + 1, length - 1)}`);
        }
        return;
      default:
        this.print(`Type = ${transferType} (Reserved), tid = 0x${hex(tid, 2)}, `);
        dataStart = 1;
        break;
    }
    this.print('Upper layer data = ');
    this.print(this.bytesText(at + dataStart, Math.max(0, length - dataStart)));
  }

  private payloadIeList(at: number, length: number): number {
    let consumed = 0;
    let position = at;
    let remaining = length;
    do {
      if (remaining < 2) {
        this.print('[ERROR: Truncated header IE]');
        return -1;
      }
      const ie = this.le(position, 2);
      if (!bit(ie, 15)) this.print('[ERROR: Payload IE with type 0] ');
      const ieLength = ie & 0x3ff;
      const groupId = (ie >> 11) & 0x0f;
      position += 2;
      if (ieLength === 0) this.print(`\n\t${PAYLOAD_IE_NAMES[groupId]} [`);
      else this.print(`\n\t${PAYLOAD_IE_NAMES[groupId]} [ length = ${ieLength}, `);
      if (remaining < 2 + ieLength) {
        this.print('[ERROR: Truncated IE data]');
        return -1;
      }
      if (this.verbose > 3 && ieLength !== 0) {
        switch (groupId) {
          case 0x1:
            this.mlmeIeList(position, ieLength);
            break;
          case 0x2:
            if (ieLength < 3) this.print('[ERROR: Vendor OUI missing]');
            else {
              this.print(`OUI = 0x${hex(this.u8(position), 2)}${hex(this.u8(position + 1), 2)}${hex(this.u8(position + 2), 2)}, `);
              this.print(`Data = ${this.bytesText(position + 3, ieLength - 3)}`);
            }
            break;
          case 0x3:
            this.multiplexedIe(position, ieLength);
            break;
          case 0x5:
            if (ieLength < 1) this.print('[ERROR: Subtype ID missing]');
            else this.print(`Subtype ID = 0x${hex(this.u8(position), 2)}, Subtype content = ${this.bytesText(position + 1, ieLength - 1)}`);
            break;
          default:
            this.print(`IE Data = ${this.bytesText(position, ieLength)}`);
            break;
        }
      } else if (ieLength !== 0) {
        this.print(`IE Data = ${this.bytesText(position, ieLength)}`);
      }
      this.print(']\n\t');
      consumed += 2 + ieLength;
      position += ieLength;
      remaining -= 2 + ieLength;
      if (groupId === 0xf) break;
    } while (remaining > 0);
    return consumed;
  }

  private auxiliarySecurityHeader(at: number, length: number): { consumed: number; level: number } | null {
    if (length < 1) {
      this.print('[ERROR: Truncated before Aux Security Header]');
      return null;
    }
    const control = this.u8(at);
    let consumed = 1;
    const level = control & 0x7;
    const keyIdMode = (control >> 3) & 0x3;
    let remaining = length - 1;
    let position = at + 1;
    if (this.verbose > 0) this.print(`\n\tSecurity Level ${level}, Key Id Mode ${keyIdMode}, `);
    if (!bit(control, 5)) {
      if (remaining < 4) {
        this.print('[ERROR: Truncated before Frame Counter]');
        return null;
      }
      if (this.verbose > 1) this.print(`Frame Counter 0x${hex(this.le(position, 4), 8)} `);
      position += 4;
      remaining -= 4;
      consumed += 4;
    }
    switch (keyIdMode) {
      case 0x00:
        if (this.verbose > 1) this.print('Implicit');
        return { consumed, level };
      case 0x02:
        if (remaining < 4) {
          this.print('[ERROR: Truncated before Key Source]');
          return null;
        }
        if (this.verbose > 1) this.print(`KeySource 0x${hex(this.le(position, 2), 4)}:${this.le(position + 2, 2).toString(16)}4x, `);
        position += 4;
        remaining -= 4;
        consumed += 4;
        break;
      case 0x03:
        if (remaining < 8) {
          this.print('[ERROR: Truncated before Key Source]');
          return null;
        }
        if (this.verbose > 1) {
          this.print('KeySource ');
          this.address(position, 8);
          this.print(', ');
        }
        position += 4;
        remaining -= 4;
        consumed += 4;
        break;
      default:
        break;
    }
    if (remaining < 1) {
      this.print('[ERROR: Truncated before Key Index]');
      return null;
    }
    if (this.verbose > 1) this.print(`KeyIndex 0x${hex(this.u8(position), 2)}, `);
    consumed += 1;
    return { consumed, level };
  }

  private commandData(commandId: number, at: number, length: number): number {
    switch (commandId) {
      case 0x01:
        if (length !== 1) {
          this.print('Invalid Association request command length');
          return -1;
        } else {
          const capability = this.u8(at);
          this.print(`${(capability & 0x02) !== 0 ? 'FFD, ' : 'RFD, '}${(capability & 0x04) !== 0 ? 'AC powered, ' : ''}${(capability & 0x08) !== 0 ? 'Receiver on when idle, ' : ''}${(capability & 0x10) !== 0 ? 'Fast association, ' : ''}${(capability & 0x40) !== 0 ? 'Security supported, ' : ''}${(capability & 0x80) !== 0 ? 'Allocate address, ' : ''}`);
          return length;
        }
      case 0x02:
        if (length !== 3) {
          this.print('Invalid Association response command length');
          return -1;
        } else {
          this.print('Short address = ');
          this.address(at, 2);
          const status = this.u8(at + 2);
          const texts: Readonly<Record<number, string>> = {
            0x00: ', Association successful', 0x01: ', PAN at capacity', 0x02: ', PAN access denied',
            0x03: ', Hooping sequence offset duplication', 0x80: ', Fast association successful',
          };
          this.print(texts[status] ?? `, Status = 0x${hex(status, 2)}`);
          return length;
        }
      case 0x03:
        if (length !== 1) {
          this.print('Invalid Disassociation Notification command length');
          return -1;
        } else {
          const reason = this.u8(at);
          if (reason === 0x00) this.print('Reserved');
          else if (reason === 0x01) this.print('Reason = The coordinator wishes the device to leave PAN');
          else if (reason === 0x02) this.print('Reason = The device wishes to leave the PAN');
          else this.print(`Reason = 0x${hex(this.u8(at + 2), 2)}`);
          return length;
        }
      case 0x04:
      case 0x05:
      case 0x06:
      case 0x07:
        return 0;
      case 0x08:
        if (length < 7 || length > 8) {
          this.print('Invalid Coordinator Realignment command length');
          return -1;
        } else {
          this.print(`Pan ID = 0x${hex(this.le(at, 2), 4)}, Coordinator short address = `);
          this.address(at + 2, 2);
          let channel = this.u8(at + 4);
          const page = length === 8 ? this.u8(at + 7) : 0x80;
          if (bit(page, 7)) {
            channel |= (page & 0x7f) << 8;
            this.print(`, Channel Number = ${channel}`);
          } else {
            this.print(`, Channel Number = ${channel}, page = ${page}`);
          }
          this.print(', Short address = ');
          this.address(at + 5, 2);
          return length;
        }
      case 0x09:
        if (length !== 1) {
          this.print('Invalid GTS Request command length');
          return -1;
        } else {
          const gts = this.u8(at);
          this.print(`GTS Length = ${gts & 0xf}, ${bit(gts, 4) ? 'Receive-only GTS' : 'Transmit-only GTS'}, ${bit(gts, 5) ? 'GTS allocation' : 'GTS deallocations'}`);
          return length;
        }
      default:
        this.print(`Command Data = ${this.bytesText(at, length)}`);
        return 0;
    }
  }

  private frameCheckSequence(length: number, shortOnly: boolean): { length: number; fcs: number; check: number } {
    let fcs = 0;
    let check = 0;
    if (shortOnly ? length < 3 : length < 4) return { length, fcs, check };
    if (!shortOnly || length > 4) {
      fcs = this.le(length - 4, 4);
      check = crc32(this.data, length - 4);
      if (check === fcs) return { length: length - 4, fcs, check };
    }
    fcs = this.le(length - 2, 2);
    check = crc16(this.data, length - 2);
    if (check === fcs) return { length: length - 2, fcs, check };
    return { length, fcs, check };
  }

  private integrityText(micAt: number, micLength: number, fcs: number, check: number): void {
    if (this.verbose > 2 && micLength !== 0) {
      this.print('\n\tMIC ');
      for (let index = 0; index < micLength; index++) this.print(hex(this.u8(micAt + index), 2));
      this.print(' ');
    }
    if (this.verbose > 2) {
      if (check === fcs) this.print(`FCS ${fcs.toString(16)} `);
      else this.print(`wrong FCS ${fcs.toString(16)} vs ${check.toString(16)} (assume no FCS stored) `);
    }
  }

  private micLength(level: number): number {
    return [0, 4, 8, 16, 0, 4, 8, 16][level];
  }

  private standardFrames(frameControl: number): boolean {
    let position = 0;
    const frameType = frameControl & 0x7;
    const frameVersion = (frameControl >> 12) & 0x3;
    const checked = this.frameCheckSequence(this.caplen, false);
    let remaining = checked.length;
    this.print(`v${frameVersion} `);
    if (this.verbose > 2) {
      if (bit(frameControl, 3)) this.print('Security Enabled, ');
      if (bit(frameControl, 4)) this.print('Frame Pending, ');
      if (bit(frameControl, 5)) this.print('AR, ');
      if (bit(frameControl, 6)) this.print('PAN ID Compression, ');
      if (bit(frameControl, 8)) this.print('Sequence Number Suppression, ');
      if (bit(frameControl, 9)) this.print('IE present, ');
    }
    if (bit(frameControl, 8)) {
      if (frameVersion < 2) this.print('[ERROR: Sequence number suppressed on frames where version < 2]');
      if (this.verbose) this.print('seq suppressed ');
      if (remaining < 2) {
        this.truncated();
        return false;
      }
      position += 2;
      remaining -= 2;
    } else {
      const sequence = this.u8(position + 2);
      if (this.verbose) this.print(`seq ${hex(sequence, 2)} `);
      if (remaining < 3) {
        this.truncated();
        return false;
      }
      position += 3;
      remaining -= 3;
    }
    const destinationLength = addressLength((frameControl >> 10) & 0x3);
    const sourceLength = addressLength((frameControl >> 14) & 0x3);
    if (sourceLength < 0) {
      this.print('[ERROR: Invalid src address mode]');
      return false;
    }
    if (destinationLength < 0) {
      this.print('[ERROR: Invalid dst address mode]');
      return false;
    }
    let sourcePan = false;
    let destinationPan = false;
    const compression = bit(frameControl, 6);
    if (frameVersion < 2) {
      if (compression) {
        sourcePan = false;
        destinationPan = true;
        if (destinationLength <= 0 || sourceLength <= 0) this.print('[ERROR: PAN ID Compression != 0, and only one address with frame version < 2]');
      } else {
        sourcePan = true;
        destinationPan = true;
      }
      if (destinationLength <= 0) destinationPan = false;
      if (sourceLength <= 0) sourcePan = false;
    } else {
      sourcePan = !compression;
      destinationPan = true;
      if (destinationLength <= 0) destinationPan = false;
      if (sourceLength <= 0) sourcePan = false;
      if (compression) {
        if (sourceLength === 0 && destinationLength === 0) destinationPan = true;
        else if ((sourceLength === 0 && destinationLength > 0) || (sourceLength > 0 && destinationLength === 0)) {
          destinationPan = false;
          sourcePan = false;
        } else if (sourceLength === 8 && destinationLength === 8) {
          destinationPan = false;
          sourcePan = false;
        }
      } else {
        if (sourceLength === 8 && destinationLength === 8) {
          destinationPan = true;
          sourcePan = false;
        }
        if (sourceLength === 8 && destinationLength === 2) sourcePan = false;
      }
    }
    if (destinationPan) {
      if (remaining < 2) {
        this.print('[ERROR: Truncated before dst_pan]');
        return false;
      }
      this.print(`${hex(this.le(position, 2), 4)}:`);
      position += 2;
      remaining -= 2;
    } else {
      this.print('-:');
    }
    if (remaining < destinationLength) {
      this.print('[ERROR: Truncated before dst_addr]');
      return false;
    }
    this.address(position, destinationLength);
    position += destinationLength;
    remaining -= destinationLength;
    this.print(' < ');
    if (sourcePan) {
      if (remaining < 2) {
        this.print('[ERROR: Truncated before dst_pan]');
        return false;
      }
      this.print(`${hex(this.le(position, 2), 4)}:`);
      position += 2;
      remaining -= 2;
    } else {
      this.print('-:');
    }
    if (remaining < sourceLength) {
      this.print('[ERROR: Truncated before dst_addr]');
      return false;
    }
    this.address(position, sourceLength);
    this.print(' ');
    position += sourceLength;
    remaining -= sourceLength;
    let securityLevel = 0;
    if (bit(frameControl, 3)) {
      const security = this.auxiliarySecurityHeader(position, remaining);
      if (security === null) return false;
      for (let index = 0; index < security.consumed; index++) this.u8(position + index);
      position += security.consumed;
      remaining -= security.consumed;
      securityLevel = security.level;
    }
    const mic = this.micLength(securityLevel);
    let micAt = 0;
    if (mic !== 0) {
      if (remaining < mic) {
        this.print('[ERROR: Truncated before MIC]');
        return false;
      }
      remaining -= mic;
      micAt = position + remaining;
    }
    let payloadIePresent = false;
    if (bit(frameControl, 9)) {
      const list = this.headerIeList(position, remaining);
      if (list === null) return false;
      position += list.consumed;
      remaining -= list.consumed;
      payloadIePresent = list.payloadPresent;
    }
    if (payloadIePresent) {
      if (securityLevel >= 4) {
        this.print('Payload IEs present, but encrypted, cannot print ');
      } else {
        const consumed = this.payloadIeList(position, remaining);
        if (consumed < 0) return false;
        position += consumed;
        remaining -= consumed;
      }
    }
    this.integrityText(micAt, mic, checked.fcs, checked.check);
    this.standardPayload(frameType, frameVersion, position, remaining);
    return true;
  }

  private standardPayload(frameType: number, frameVersion: number, start: number, length: number): void {
    let position = start;
    let remaining = length;
    if (frameType === 0x00) {
      if (frameVersion < 2) {
        if (remaining < 2) {
          this.print('[ERROR: Truncated before beacon information]');
          return;
        }
        this.superframe(this.le(position, 2));
        position += 2;
        remaining -= 2;
        if (remaining < 1) {
          this.print('[ERROR: Truncated before GTS info]');
          return;
        }
        const gts = this.gtsInfo(position, remaining);
        if (gts < 0) return;
        position += gts;
        remaining -= gts;
        if (remaining < 1) {
          this.print('[ERROR: Truncated before pending addresses]');
          return;
        }
        const pending = this.pendingAddresses(position, remaining);
        if (pending < 0) return;
        for (let index = 0; index < pending; index++) this.u8(position + index);
        position += pending;
        remaining -= pending;
      }
      this.defaultPrint(position, remaining);
    } else if (frameType === 0x01 || frameType === 0x02) {
      this.defaultPrint(position, remaining);
    } else if (frameType === 0x03) {
      if (remaining < 1) {
        this.print('[ERROR: Truncated before Command ID]');
      } else {
        const commandId = this.u8(position);
        this.print(commandId >= 0x30 ? `Command ID = Reserved 0x${hex(commandId, 2)} ` : `Command ID = ${COMMAND_NAMES[commandId]} `);
        position += 1;
        remaining -= 1;
        if (remaining !== 0) {
          const consumed = this.commandData(commandId, position, remaining);
          if (consumed >= 0) {
            position += consumed;
            remaining -= consumed;
          }
        }
      }
      this.defaultPrint(position, remaining);
    }
  }

  private multipurposeFrame(frameControl: number): boolean {
    let position = 0;
    const checked = this.frameCheckSequence(this.caplen, true);
    let remaining = checked.length;
    let panIdPresent = false;
    let iePresent = false;
    let securityEnabled = false;
    if (bit(frameControl, 3)) {
      const frameVersion = (frameControl >> 12) & 0x3;
      this.print(`v${frameVersion} `);
      panIdPresent = bit(frameControl, 8);
      iePresent = bit(frameControl, 15);
      securityEnabled = bit(frameControl, 9);
      if (this.verbose > 2) {
        if (securityEnabled) this.print('Security Enabled, ');
        if (bit(frameControl, 11)) this.print('Frame Pending, ');
        if (bit(frameControl, 14)) this.print('AR, ');
        if (panIdPresent) this.print('PAN ID Present, ');
        if (bit(frameControl, 10)) this.print('Sequence Number Suppression, ');
        if (iePresent) this.print('IE present, ');
      }
      if (bit(frameControl, 10)) {
        if (remaining < 2) {
          this.truncated();
          return false;
        }
        position += 2;
        remaining -= 2;
      } else {
        const sequence = this.u8(position + 2);
        if (this.verbose) this.print(`seq ${hex(sequence, 2)} `);
        if (remaining < 3) {
          this.truncated();
          return false;
        }
        position += 3;
        remaining -= 3;
      }
    } else {
      const sequence = this.u8(position + 1);
      position += 2;
      remaining -= 2;
      if (this.verbose) this.print(`seq ${hex(sequence, 2)} `);
    }
    const destinationLength = addressLength((frameControl >> 4) & 0x3);
    const sourceLength = addressLength((frameControl >> 6) & 0x3);
    if (sourceLength < 0) {
      this.print('[ERROR: Invalid src address mode]');
      return false;
    }
    if (destinationLength < 0) {
      this.print('[ERROR: Invalid dst address mode]');
      return false;
    }
    if (panIdPresent) {
      if (remaining < 2) {
        this.print('[ERROR: Truncated before dst_pan]');
        return false;
      }
      this.print(`${hex(this.le(position, 2), 4)}:`);
      position += 2;
      remaining -= 2;
    } else {
      this.print('-:');
    }
    if (remaining < destinationLength) {
      this.print('[ERROR: Truncated before dst_addr]');
      return false;
    }
    this.address(position, destinationLength);
    position += destinationLength;
    remaining -= destinationLength;
    this.print(' < ');
    this.print(' -:');
    if (remaining < sourceLength) {
      this.print('[ERROR: Truncated before dst_addr]');
      return false;
    }
    this.address(position, sourceLength);
    this.print(' ');
    position += sourceLength;
    remaining -= sourceLength;
    let securityLevel = 0;
    if (securityEnabled) {
      const security = this.auxiliarySecurityHeader(position, remaining);
      if (security === null) return false;
      for (let index = 0; index < security.consumed; index++) this.u8(position + index);
      position += security.consumed;
      remaining -= security.consumed;
      securityLevel = security.level;
    }
    const mic = this.micLength(securityLevel);
    let micAt = 0;
    if (mic !== 0) {
      if (remaining < mic) {
        this.print('[ERROR: Truncated before MIC]');
        return false;
      }
      remaining -= mic;
      micAt = position + remaining;
    }
    let payloadIePresent = false;
    if (iePresent) {
      const list = this.headerIeList(position, remaining);
      if (list === null) return false;
      position += list.consumed;
      remaining -= list.consumed;
      payloadIePresent = list.payloadPresent;
    }
    if (payloadIePresent) {
      if (securityLevel >= 4) {
        this.print('Payload IEs present, but encrypted, cannot print ');
      } else {
        const consumed = this.payloadIeList(position, remaining);
        if (consumed < 0) return false;
        position += consumed;
        remaining -= consumed;
      }
    }
    this.integrityText(micAt, mic, checked.fcs, checked.check);
    this.defaultPrint(position, remaining);
    return true;
  }

  run(): void {
    if (this.caplen < 2) {
      this.truncated();
      this.handled = this.caplen !== 0;
      return;
    }
    const frameControl = this.le(0, 2);
    const frameType = frameControl & 0x7;
    this.print(`IEEE 802.15.4 ${FRAME_TYPES[frameType]} packet `);
    try {
      if (frameType <= 0x03) this.handled = this.standardFrames(frameControl);
      else if (frameType === 0x05) this.handled = this.multipurposeFrame(frameControl);
    } catch (error) {
      if (!(error instanceof Truncated)) throw error;
      this.truncated();
      this.aborted = true;
    }
  }
}

export function ieee802154Line(meta: Ieee802154Meta, opt: TcpdumpOptions): string {
  let bytes = meta.bytes;
  if (meta.tap) {
    if (bytes.length < 4) return ' [|802.15.4_tap]';
    const length = bytes[2] | (bytes[3] << 8);
    if (bytes[0] !== 0 || length < 4) return ' (invalid)';
    if (bytes.length < length) return ' [|802.15.4_tap]';
    bytes = bytes.slice(length);
  }
  const printer = new Printer(bytes, opt);
  printer.run();
  return printer.out;
}

const TAP_MINIMUM_BYTES = 4;

export function ieee802154ConsumedBytes(bytes: readonly number[], tap: boolean): number {
  let skipped = 0;
  let data = bytes;
  if (tap) {
    if (bytes.length < TAP_MINIMUM_BYTES) return bytes.length;
    const length = bytes[2] | (bytes[3] << 8);
    if (bytes[0] !== 0 || length < TAP_MINIMUM_BYTES) return 0;
    if (bytes.length < length) return bytes.length;
    skipped = length;
    data = bytes.slice(length);
  }
  if (data.length < 2) return skipped + data.length;
  const printer = new Printer(data, { verbose: 0, hex: 'none' });
  printer.run();
  return printer.aborted ? 0 : skipped + (printer.handled ? 1 : 0);
}

export function ieee802154Inner(bytes: readonly number[], caplen: number, opt: TcpdumpOptions): { text: string; handled: boolean; aborted: boolean } {
  const printer = new Printer(bytes, opt, caplen);
  printer.run();
  return { text: printer.out, handled: printer.handled, aborted: printer.aborted };
}

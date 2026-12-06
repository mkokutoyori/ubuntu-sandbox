import { formatFixed } from '@/network/devices/linux/editors/vim/VimFloat';
import { Truncated } from './TcpdumpTruncated';

const FMAXINT = 4294967296;
const RTCP_HEADER_BYTES = 8;
const RTCP_SENDER_BYTES = 20;
const RTCP_REPORT_BYTES = 24;
const PT_SR = 200;
const PT_RR = 201;
const PT_SDES = 202;
const PT_BYE = 203;

function reader(bytes: readonly number[]): { u8: (at: number) => number; be: (at: number, width: number) => number } {
  const u8 = (at: number): number => {
    if (at >= bytes.length) throw new Truncated();
    return bytes[at];
  };
  return {
    u8,
    be: (at, width) => {
      let value = 0;
      for (let index = 0; index < width; index++) value = value * 256 + u8(at + index);
      return value;
    },
  };
}

export function vatText(payload: readonly number[], length: number): string {
  const { be } = reader(payload);
  try {
    if (length < 2) return `udp/va/vat, length ${length} < 2`;
    const ts = be(0, 2);
    if ((ts & 0xf060) !== 0) return `udp/vt ${length} ${ts & 0x3ff} / ${ts >> 10}`;
    if (length < 8) return `udp/vat, length ${length} < 8`;
    const i0 = be(0, 4);
    const i1 = be(4, 4);
    let text = `udp/vat ${length - 8} c${i0 & 0xffff} ${i1}${(i0 & 0x800000) !== 0 ? '*' : ''}`;
    if ((i0 & 0x1f0000) !== 0) text += ` f${(i0 >>> 16) & 0x1f}`;
    if ((i0 & 0x3f000000) !== 0) text += ` s${(i0 >>> 24) & 0x3f}`;
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return ' [|vat]';
  }
}

export function rtpText(payload: readonly number[], declared: number, verbose: number): string {
  const { be } = reader(payload);
  let text = '';
  try {
    if (declared < 8) return `udp/rtp, length ${declared} < 8`;
    const i0 = be(0, 4);
    const i1 = be(4, 4);
    let dlen = declared - 8;
    let word = 2;
    let remaining = (declared >>> 2) - 2;
    let hasOption = false;
    let hasExtension = false;
    let contentType: number;
    let hasMarker: boolean;
    let kind: string;
    if ((i0 >>> 30) === 1) {
      hasOption = (i0 & 0x800000) !== 0;
      contentType = (i0 >>> 16) & 0x3f;
      hasMarker = (i0 & 0x400000) !== 0;
      kind = 'rtpv1';
    } else {
      if (dlen < 4) return `udp/rtp, length ${dlen + 8} < 12`;
      hasExtension = (i0 & 0x10000000) !== 0;
      contentType = (i0 >>> 16) & 0x7f;
      hasMarker = (i0 & 0x800000) !== 0;
      dlen -= 4;
      kind = 'rtp';
      word += 1;
      remaining -= 1;
    }
    text += `udp/${kind} ${dlen} c${contentType} ${hasOption || hasExtension ? '+' : ''}${hasMarker ? '*' : ''} ${i0 & 0xffff} ${i1}`;
    if (verbose > 0) {
      text += ` ${be(8, 4)}`;
      if (hasOption) {
        let option: number;
        do {
          option = be(word * 4, 4);
          const optionLength = (option >>> 16) & 0xff;
          if (optionLength === 0 || optionLength > remaining) return `${text} !opt`;
          word += optionLength;
          remaining -= optionLength;
        } while ((option & 0x80000000) === 0);
      }
      if (hasExtension) {
        const extensionLength = (be(word * 4, 4) & 0xffff) + 1;
        if (extensionLength > remaining) return `${text} !ext`;
        word += extensionLength;
      }
      if (contentType === 0x1f) text += ` 0x${(be(word * 4, 4) >>> 16).toString(16).padStart(4, '0')}`;
    }
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return `${text} [|rtp]`;
  }
}

export function rtcpText(payload: readonly number[], verbose: number): string {
  const { be } = reader(payload);
  let text = '';
  let at = 0;
  while (at < payload.length) {
    try {
      if (at + RTCP_HEADER_BYTES > payload.length) return `${text} [|rtcp]`;
      const length = (be(at + 2, 2) + 1) * 4;
      const flags = be(at, 2);
      let count = (flags >>> 8) & 0x1f;
      let reports = at + RTCP_HEADER_BYTES;
      switch (flags & 0xff) {
        case PT_SR: {
          text += ' sr';
          if (length !== count * RTCP_REPORT_BYTES + RTCP_SENDER_BYTES + RTCP_HEADER_BYTES) text += ` [${length}]`;
          if (verbose > 0) text += ` ${be(at + 4, 4)}`;
          if (at + RTCP_HEADER_BYTES + RTCP_SENDER_BYTES > payload.length) return `${text} [|rtcp]`;
          const sender = at + RTCP_HEADER_BYTES;
          const ts = be(sender, 4) + be(sender + 4, 4) / FMAXINT;
          text += ` @${formatFixed(ts, 2)} ${be(sender + 8, 4)} ${be(sender + 12, 4)}p ${be(sender + 16, 4)}b`;
          reports = sender + RTCP_SENDER_BYTES;
          break;
        }
        case PT_RR:
          text += ' rr';
          if (length !== count * RTCP_REPORT_BYTES + RTCP_HEADER_BYTES) text += ` [${length}]`;
          if (verbose > 0) text += ` ${be(at + 4, 4)}`;
          break;
        case PT_SDES:
          text += ` sdes ${length}`;
          if (verbose > 0) text += ` ${be(at + 4, 4)}`;
          count = 0;
          break;
        case PT_BYE:
          text += ` bye ${length}`;
          if (verbose > 0) text += ` ${be(at + 4, 4)}`;
          count = 0;
          break;
        default:
          text += ` type-0x${(flags & 0xff).toString(16)} ${length}`;
          count = 0;
          break;
      }
      if (count > 1) text += ` c${count}`;
      while (count !== 0) {
        if (reports + RTCP_REPORT_BYTES > payload.length) return `${text} [|rtcp]`;
        if (verbose > 0) text += ` ${be(reports, 4)}`;
        const lastSender = be(reports + 16, 4) / 65536;
        const delay = be(reports + 20, 4) / 65536;
        text += ` ${be(reports + 4, 4) & 0x00ffffff}l ${be(reports + 8, 4)}s ${be(reports + 12, 4)}j @${formatFixed(lastSender, 2)}+${formatFixed(delay, 2)}`;
        reports += RTCP_REPORT_BYTES;
        count -= 1;
      }
      at += length;
    } catch (error) {
      if (!(error instanceof Truncated)) throw error;
      return `${text} [|rtcp]`;
    }
  }
  return text;
}

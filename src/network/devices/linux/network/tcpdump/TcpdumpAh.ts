import { signalLongjmp } from './TcpdumpTruncated';

export const AH_PROTOCOL = 51;

export interface AhResult {
  text: string;
  advance: number;
  next: number;
}

export function ahPrint(bytes: readonly number[], verbose: number): AhResult {
  if (bytes.length < 1) return { text: ' [|ah]', advance: 0, next: 0 };
  const next = bytes[0];
  const need = (count: number): void => {
    if (bytes.length < count) throw new RangeError('truncated');
  };
  let text = 'AH';
  try {
    need(2);
    const payloadLength = bytes[1];
    const headerLength = (payloadLength + 2) * 4;
    text += '(';
    if (verbose) text += `length=${payloadLength}(${headerLength}-bytes),`;
    need(4);
    const reserved = (bytes[2] << 8) | bytes[3];
    if (reserved) text += `reserved=0x${reserved.toString(16)}[MustBeZero],`;
    need(8);
    const spi = ((bytes[4] << 24) | (bytes[5] << 16) | (bytes[6] << 8) | bytes[7]) >>> 0;
    text += `spi=0x${spi.toString(16).padStart(8, '0')},`;
    need(12);
    const sequence = ((bytes[8] << 24) | (bytes[9] << 16) | (bytes[10] << 8) | bytes[11]) >>> 0;
    text += `seq=0x${sequence.toString(16)},icv=0x`;
    for (let at = 12; at < headerLength; at++) {
      need(at + 1);
      text += bytes[at].toString(16).padStart(2, '0');
    }
    return { text: `${text}): `, advance: headerLength, next };
  } catch (error) {
    if (error instanceof RangeError) {
      signalLongjmp();
      return { text: `${text} [|ah]`, advance: 0, next };
    }
    throw error;
  }
}

import { OF_HEADER_BYTES, OfPrinter, OfTruncated, of10MessageInfo, type OfContext, type OfMessageInfo } from './TcpdumpOpenflow10';
import { of13MessageInfo } from './TcpdumpOpenflow13';

export const OPENFLOW_PORT_OLD = 6633;
export const OPENFLOW_PORT_IANA = 6653;

const TRUNCATED = ' [|openflow]';
const VERSION_NAMES: Readonly<Record<number, string>> = { 1: '1.0', 2: '1.1', 3: '1.2', 4: '1.3', 5: '1.4', 6: '1.5' };
const VERSION_1_0 = 1;
const VERSION_1_3 = 4;

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function run(p: OfPrinter, start: number, length: number): void {
  let cp = start;
  let len = length;
  const fwd = (n: number): void => {
    cp += n;
    len -= n;
  };
  p.emit(': OpenFlow');
  while (len) {
    const version = p.u8(cp);
    fwd(1);
    p.emit(`\n\tversion ${VERSION_NAMES[version] ?? `unknown (0x${hex2(version)})`}`);
    if (len < 1) return partialHeader(p, cp, len);
    const type = p.u8(cp);
    fwd(1);
    const info: OfMessageInfo | null = version === VERSION_1_0 ? of10MessageInfo(type) : version === VERSION_1_3 ? of13MessageInfo(type) : null;
    if (info !== null) p.emit(`, type ${info.name}`);
    else p.emit(`, type unknown (0x${hex2(type)})`);
    if (len < 2) return partialHeader(p, cp, len);
    const messageLength = p.u16(cp);
    fwd(2);
    p.emit(`, length ${messageLength}${messageLength < OF_HEADER_BYTES ? ' (too short!)' : ''}`);
    if (len < 4) return partialHeader(p, cp, len);
    p.emit(`, xid 0x${p.u32(cp).toString(16).padStart(8, '0')}`);
    fwd(4);
    if (messageLength < OF_HEADER_BYTES) {
      p.emit(' (invalid)');
      p.need(cp, len);
      return;
    }
    p.message(cp, messageLength - OF_HEADER_BYTES, info);
    if (messageLength - OF_HEADER_BYTES > len) break;
    fwd(messageLength - OF_HEADER_BYTES);
  }
}

function partialHeader(p: OfPrinter, cp: number, len: number): void {
  p.emit(' (end of TCP payload)');
  p.need(cp, len);
}

export function openflowText(bytes: readonly number[], length: number, context: OfContext): string {
  const printer = new OfPrinter(bytes, context);
  try {
    run(printer, 0, length);
  } catch (error) {
    if (error instanceof OfTruncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}

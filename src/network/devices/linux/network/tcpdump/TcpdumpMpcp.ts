import { bitTokens, type BitToken } from './TcpdumpTokens';
import { hexPrintLines } from './TcpdumpHex';
import { Truncated } from './TcpdumpTruncated';

const OPCODES: Readonly<Record<number, string>> = { 1: 'Pause', 2: 'Gate', 3: 'Report', 4: 'Register Request', 5: 'Register', 6: 'Register ACK' };
const GRANT_NUMBER_MASK = 0x7;
const GRANT_FLAGS: readonly BitToken[] = [[0x08, 'Discovery'], [0x10, 'Force Grant #1'], [0x20, 'Force Grant #2'], [0x40, 'Force Grant #3'], [0x80, 'Force Grant #4']];
const REGISTER_REQUEST_FLAGS: readonly BitToken[] = [[1, 'Register'], [3, 'De-Register']];
const REGISTER_FLAGS: readonly BitToken[] = [[1, 'Re-Register'], [2, 'De-Register'], [3, 'ACK'], [4, 'NACK']];
const REPORT_BITMAP: readonly BitToken[] = [[0x01, 'Q0'], [0x02, 'Q1'], [0x04, 'Q2'], [0x08, 'Q3'], [0x10, 'Q4'], [0x20, 'Q5'], [0x40, 'Q6'], [0x80, 'Q7']];
const REGISTER_ACK_FLAGS: readonly BitToken[] = [[1, 'ACK']];

export function mpcpText(bytes: readonly number[], length: number, verbose: number): string {
  const u8 = (at: number): number => {
    if (at >= bytes.length) throw new Truncated();
    return bytes[at];
  };
  const be = (at: number, width: number): number => {
    let value = 0;
    for (let index = 0; index < width; index++) value = value * 256 + u8(at + index);
    return value;
  };
  let text = '';
  try {
    const opcode = be(0, 2);
    text += `MPCP, Opcode ${OPCODES[opcode] ?? `Unknown (${opcode})`}`;
    if (opcode !== 1) text += `, Timestamp ${be(2, 4)} ticks`;
    text += `, length ${length}`;
    if (verbose === 0) return text;
    let at = 6;
    switch (opcode) {
      case 1:
        break;
      case 2: {
        const grants = u8(at) & GRANT_NUMBER_MASK;
        text += `\n\tGrant Numbers ${grants}, Flags [ ${bitTokens(GRANT_FLAGS, u8(at) & ~GRANT_NUMBER_MASK & 0xff, '?')} ]`;
        at += 1;
        for (let grant = 1; grant <= grants; grant++) {
          text += `\n\tGrant #${grant}, Start-Time ${be(at, 4)} ticks, duration ${be(at + 4, 2)} ticks`;
          at += 6;
        }
        text += `\n\tSync-Time ${be(at, 2)} ticks`;
        break;
      }
      case 3: {
        const queueSets = u8(at);
        at += 1;
        text += `\n\tTotal Queue-Sets ${queueSets}`;
        for (let queueSet = 1; queueSet < queueSets; queueSet++) {
          let bitmap = u8(at);
          text += `\n\t  Queue-Set #${queueSets}, Report-Bitmap [ ${bitTokens(REPORT_BITMAP, bitmap, 'Unknown')} ]`;
          at += 1;
          let report = 1;
          while (bitmap !== 0) {
            if ((bitmap & 1) !== 0) {
              text += `\n\t    Q${report} Report, Duration ${be(at, 2)} ticks`;
              at += 2;
            }
            report += 1;
            bitmap >>= 1;
          }
        }
        break;
      }
      case 4:
        text += `\n\tFlags [ ${bitTokens(REGISTER_REQUEST_FLAGS, u8(at), 'Reserved')} ], Pending-Grants ${u8(at + 1)}`;
        break;
      case 5:
        text += `\n\tAssigned-Port ${be(at, 2)}, Flags [ ${bitTokens(REGISTER_FLAGS, u8(at + 2), 'Reserved')} ]\n\tSync-Time ${be(at + 3, 2)} ticks, Echoed-Pending-Grants ${u8(at + 5)}`;
        break;
      case 6:
        text += `\n\tEchoed-Assigned-Port ${be(at + 1, 2)}, Flags [ ${bitTokens(REGISTER_ACK_FLAGS, u8(at), 'Reserved')} ]\n\tEchoed-Sync-Time ${be(at + 3, 2)} ticks`;
        break;
      default:
        text += hexPrintLines(bytes.slice(0, length), '\n\t');
        break;
    }
    return text;
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return `${text} [|mpcp]`;
  }
}

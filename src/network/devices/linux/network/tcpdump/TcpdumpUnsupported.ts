import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';

export function unsupportedLine(bytes: readonly number[], opt: TcpdumpOptions): string {
  const suppressed = opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed ? 'UNSUPPORTED' : `UNSUPPORTED${hexAndAsciiLines(bytes, '\n\t')}`;
}

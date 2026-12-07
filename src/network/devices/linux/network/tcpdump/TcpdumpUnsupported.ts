import { hexAndAsciiLines } from './TcpdumpHex';

export function unsupportedLine(bytes: readonly number[]): string {
  return `UNSUPPORTED${hexAndAsciiLines(bytes, '\n\t')}`;
}

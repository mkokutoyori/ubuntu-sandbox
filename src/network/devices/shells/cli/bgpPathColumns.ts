import { padToWidth } from './TextTable';

const ORIGIN_LETTER: Readonly<Record<string, string>> = { igp: 'i', egp: 'e', incomplete: '?' };
const PREFIX_WIDTH = 17;
const WRAPPED_INDENT = 20;

export interface BgpPathCells {
  readonly nextHop: string;
  readonly med?: number;
  readonly localPref?: number;
  readonly weight: number;
  readonly asPath: readonly number[];
  readonly origin: string;
  readonly best: boolean;
  readonly internal: boolean;
  readonly valid?: boolean;
  readonly suppressed?: boolean;
  readonly asSet?: readonly number[];
}

const right = (value: number | undefined, width: number): string => padToWidth(value === undefined ? '' : String(value), width, 'right');

export function bgpPathColumns(prefix: string, path: BgpPathCells): string {
  const lead = prefix.length >= PREFIX_WIDTH ? `${prefix}\n${' '.repeat(WRAPPED_INDENT)}` : padToWidth(prefix, PREFIX_WIDTH);
  return `${path.suppressed === true ? 's' : path.valid === false ? ' ' : '*'}${path.best ? '>' : ' '}${path.internal ? 'i' : ' '}${lead}${padToWidth(path.nextHop, 16)}${right(path.med, 10)}${right(path.localPref, 7)}${right(path.weight, 7)}`;
}

export const bgpAsPathText = ({ asPath, asSet }: Pick<BgpPathCells, 'asPath' | 'asSet'>): string =>
  [...asPath, ...(asSet?.length ? [`{${asSet.join(',')}}`] : [])].join(' ');

export function bgpPathTail(path: BgpPathCells): string {
  return [...(path.asPath.length + (path.asSet?.length ?? 0) > 0 ? [bgpAsPathText(path)] : []), ORIGIN_LETTER[path.origin] ?? '?'].join(' ');
}

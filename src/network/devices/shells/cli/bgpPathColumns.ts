import { padToWidth } from './TextTable';

const ORIGIN_LETTER: Readonly<Record<string, string>> = { igp: 'i', egp: 'e', incomplete: '?' };
const PREFIX_WIDTH = 17;
const WRAPPED_INDENT = 20;
const SHORT_NEXT_HOP = 16;
const NEXT_HOP_WIDTH = 20;
const METRIC_END = 26;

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
  readonly confederationPath?: readonly number[];
}

const right = (value: number | undefined, width: number): string => padToWidth(value === undefined ? '' : String(value), width, 'right');

function nextHopAndMetric({ nextHop, med }: BgpPathCells): string {
  if (nextHop.length < SHORT_NEXT_HOP) return `${padToWidth(nextHop, SHORT_NEXT_HOP)}${right(med, METRIC_END - SHORT_NEXT_HOP)}`;
  const lead = nextHop.length < NEXT_HOP_WIDTH ? padToWidth(nextHop, NEXT_HOP_WIDTH) : `${nextHop}\n${' '.repeat(WRAPPED_INDENT + NEXT_HOP_WIDTH)}`;
  return `${lead}${right(med, METRIC_END - NEXT_HOP_WIDTH)}`;
}

export const BGP_TABLE_LEGEND: readonly string[] = [
  'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,',
  '              r RIB-failure, S Stale, m multipath, b backup-path, x best-external',
  'Origin codes: i - IGP, e - EGP, ? - incomplete',
  '',
  '   Network          Next Hop            Metric LocPrf Weight Path',
];

export function bgpPathColumns(prefix: string, path: BgpPathCells): string {
  const lead = prefix.length >= PREFIX_WIDTH ? `${prefix}\n${' '.repeat(WRAPPED_INDENT)}` : padToWidth(prefix, PREFIX_WIDTH);
  return `${path.suppressed === true ? 's' : path.valid === false ? ' ' : '*'}${path.best ? '>' : ' '}${path.internal ? 'i' : ' '}${lead}${nextHopAndMetric(path)}${right(path.localPref, 7)}${right(path.weight, 7)}`;
}

export const bgpAsPathText = ({ asPath, asSet, confederationPath }: Pick<BgpPathCells, 'asPath' | 'asSet' | 'confederationPath'>): string =>
  [...(confederationPath?.length ? [`(${confederationPath.join(' ')})`] : []), ...asPath, ...(asSet?.length ? [`{${asSet.join(',')}}`] : [])].join(' ');

export function bgpPathTail(path: BgpPathCells): string {
  return [...(bgpAsPathText(path) === '' ? [] : [bgpAsPathText(path)]), ORIGIN_LETTER[path.origin] ?? '?'].join(' ');
}

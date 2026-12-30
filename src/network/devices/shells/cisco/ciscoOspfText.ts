import type { ExternalSummary } from '@/network/ospf/ExternalSummary';
import type { RedistributedRoute } from '@/network/ospf/LinkStateEngine';
import type { OSPFArea, OSPFInterface, OSPFPacketStats } from '@/network/ospf/types';

export function ospfTrafficLines(s: Readonly<OSPFPacketStats>): string[] {
  return [
    `  Rcvd: ${s.rxHello + s.rxDBD + s.rxLSR + s.rxLSU + s.rxLSAck} total, ${s.rxChecksumErrors} checksum errors`,
    `         ${s.rxHello} hello, ${s.rxDBD} database desc, ${s.rxLSR} link state req`,
    `         ${s.rxLSU} link state updates, ${s.rxLSAck} link state acks`,
    `  Sent: ${s.txHello + s.txDBD + s.txLSR + s.txLSU + s.txLSAck} total`,
    `         ${s.txHello} hello, ${s.txDBD} database desc, ${s.txLSR} link state req`,
    `         ${s.txLSU} link state updates, ${s.txLSAck} link state acks`,
  ];
}

export function ospfSummaryLines(summaries: ReadonlyMap<ExternalSummary, RedistributedRoute | null>): string[] {
  return [...summaries].map(([summary, route]) =>
    `${summary.network}/${summary.mask} Metric ${route?.metric ?? -1}, Type ${route?.metricType ?? 0}, Tag ${summary.tag ?? 0}`);
}

export interface NssaOptions {
  noRedistribution?: boolean;
  originatesDefault?: boolean;
  metric?: number;
  metricType?: 1 | 2;
  noSummary?: boolean;
}

export function nssaWords(nssa: NssaOptions): string[] {
  return [
    ...(nssa.noRedistribution === true ? ['no-redistribution'] : []), ...(nssa.originatesDefault === true ? ['default-information-originate'] : []),
    ...(nssa.metricType === undefined ? [] : [`metric-type ${nssa.metricType}`]), ...(nssa.metric === undefined ? [] : [`metric ${nssa.metric}`]),
    ...(nssa.noSummary === true ? ['no-summary'] : []),
  ];
}

export function nssaOptionsTyped(args: Readonly<Record<string, string | undefined>>): NssaOptions {
  return {
    ...(args['no-redistribution'] === undefined ? {} : { noRedistribution: true }),
    ...(args['default-information-originate'] === undefined ? {} : { originatesDefault: true }),
    ...(args['metric-type'] === undefined ? {} : { metricType: Number(args['metric-type']) as 1 | 2 }),
    ...(args.metric === undefined ? {} : { metric: Number(args.metric) }),
    ...(args['no-summary'] === undefined ? {} : { noSummary: true }),
  };
}

export function nssaOptionsChanged(held: NssaOptions | undefined, typed: NssaOptions, present: boolean): NssaOptions | undefined | null {
  if (!present) {
    if (held === undefined) return null;
    return Object.keys(typed).length === 0 ? undefined : Object.fromEntries(Object.entries(held).filter(([option]) => !(option in typed)));
  }
  const wanted = { ...held, ...typed };
  return wanted.originatesDefault !== true && (wanted.metric !== undefined || wanted.metricType !== undefined) ? null : wanted;
}

export function ospfHelloText(iface: Pick<OSPFInterface, 'helloMultiplier' | 'helloInterval'>, periodMs: number): string {
  return iface.helloMultiplier === undefined ? String(iface.helloInterval) : `${periodMs} msec`;
}

export function nssaOptionsOf(area: OSPFArea): NssaOptions {
  return {
    ...(area.nssaRedistributes === false ? { noRedistribution: true } : {}), ...(area.nssaDefaultInfoOriginate === true ? { originatesDefault: true } : {}),
    ...(area.nssaDefaultMetric === undefined ? {} : { metric: area.nssaDefaultMetric }), ...(area.nssaDefaultMetricType === undefined ? {} : { metricType: area.nssaDefaultMetricType }),
    ...(area.nssaNoSummary === true ? { noSummary: true } : {}),
  };
}

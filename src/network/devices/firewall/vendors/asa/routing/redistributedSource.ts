import type { RedistributedSource } from '../../../routing/redistribution';
import { routeTypesMatched, type AsaOspfMatchable } from './AsaOspfState';

export interface AsaRunningRouters {
  readonly eigrp?: number;
  readonly bgp?: number;
  readonly keepsInternalBgp: boolean;
}

export function redistributedSource(from: string, entry: AsaOspfMatchable, running: AsaRunningRouters): readonly RedistributedSource[] {
  return sourcesNamed(from, entry, running).map((source) => (entry.routeMap === undefined ? source : { ...source, routeMap: entry.routeMap }));
}

function sourcesNamed(from: string, entry: AsaOspfMatchable, running: AsaRunningRouters): readonly RedistributedSource[] {
  const [source, instance] = from.split(' ');
  switch (source) {
    case 'ospf': return [{ source, processId: Number(instance), match: routeTypesMatched(entry) }];
    case 'eigrp': return running.eigrp === Number(instance) ? [{ source }] : [];
    case 'bgp': return running.bgp === Number(instance) ? [{ source, ...(running.keepsInternalBgp ? { match: ['ebgp'] } : {}) }] : [];
    default: return [{ source }];
  }
}

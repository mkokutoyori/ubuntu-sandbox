import type { AsaOspfInterface, AsaOspfProcess } from './AsaOspfState';

export class AsaRoutingState {
  readonly ospf = new Map<number, AsaOspfProcess>();
  readonly ospfInterfaces = new Map<string, AsaOspfInterface>();
}

import type { AsaBgpProcess } from './AsaBgpState';
import type { AsaEigrpInterface, AsaEigrpProcess } from './AsaEigrpState';
import type { AsaRipInterface, AsaRipProcess } from './AsaRipState';
import type { AsaOspfInterface, AsaOspfProcess } from './AsaOspfState';

export class AsaRoutingState {
  readonly ospf = new Map<number, AsaOspfProcess>();
  readonly ospfInterfaces = new Map<string, AsaOspfInterface>();
  eigrp?: AsaEigrpProcess;
  readonly eigrpInterfaces = new Map<string, Map<number, AsaEigrpInterface>>();
  rip?: AsaRipProcess;
  readonly ripInterfaces = new Map<string, AsaRipInterface>();
  bgp?: AsaBgpProcess;
  readonly delays = new Map<string, number>();
}

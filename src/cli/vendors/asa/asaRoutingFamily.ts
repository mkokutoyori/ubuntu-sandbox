import type { CommandSpec } from '../../CommandTable';
import { asaEigrpFamily, type AsaEigrpHost } from './asaEigrpFamily';
import { asaRipFamily, type AsaRipHost } from './asaRipFamily';
import { asaOspfFamily, type AsaOspfHost } from './asaOspfFamily';

export interface AsaRoutingHosts {
  readonly ospf: AsaOspfHost;
  readonly eigrp: AsaEigrpHost;
  readonly rip: AsaRipHost;
}

export function asaRoutingFamily(hosts: () => AsaRoutingHosts): CommandSpec[] {
  return [
    ...asaOspfFamily(() => hosts().ospf),
    ...asaEigrpFamily(() => hosts().eigrp),
    ...asaRipFamily(() => hosts().rip),
  ];
}

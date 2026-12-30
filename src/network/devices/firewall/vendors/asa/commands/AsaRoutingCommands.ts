import type { AsaRoutingHosts } from '@/cli/vendors/asa/asaRoutingFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { AsaEigrpCommands } from './AsaEigrpCommands';
import { AsaOspfCommands, type AsaRoutingShell } from './AsaOspfCommands';

export class AsaRoutingCommands implements AsaRoutingHosts {
  readonly ospf: AsaOspfCommands;
  readonly eigrp: AsaEigrpCommands;

  constructor(fw: AsaFirewall, shell: AsaRoutingShell) {
    this.ospf = new AsaOspfCommands(fw, shell);
    this.eigrp = new AsaEigrpCommands(fw, shell);
  }

  forgetSelection(): void { this.ospf.forgetSelection(); }
}

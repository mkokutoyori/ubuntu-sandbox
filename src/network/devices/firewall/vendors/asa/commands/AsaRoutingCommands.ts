import type { AsaRoutingHosts } from '@/cli/vendors/asa/asaRoutingFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { AsaEigrpCommands } from './AsaEigrpCommands';
import { AsaOspfCommands, type AsaRoutingShell } from './AsaOspfCommands';
import { AsaRipCommands } from './AsaRipCommands';

export class AsaRoutingCommands implements AsaRoutingHosts {
  readonly ospf: AsaOspfCommands;
  readonly eigrp: AsaEigrpCommands;
  readonly rip: AsaRipCommands;

  constructor(fw: AsaFirewall, shell: AsaRoutingShell) {
    this.ospf = new AsaOspfCommands(fw, shell);
    this.eigrp = new AsaEigrpCommands(fw, shell);
    this.rip = new AsaRipCommands(fw, shell);
  }

  forgetSelection(): void { this.ospf.forgetSelection(); }
}

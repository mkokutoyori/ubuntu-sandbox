import type { LinuxCommandContext } from '../../../commands/LinuxCommandContext';
import { hostnamedOf } from '../../../hostnamed/LinuxHostnamedPlatform';
import type { BusService } from '../BusObject';
import type { BusValue } from '../BusValue';
import { singleObject } from '../SingleObject';
import { RESOLVE1_MANAGER } from '../SystemdVtables';

export function resolveBusService({ net, executor }: LinuxCommandContext): BusService {
  const service = net.getResolvedService();
  const read = (name: string): BusValue | undefined => {
    switch (name) {
      case 'LLMNRHostname': return hostnamedOf(executor).kernelHostname().split('.')[0];
      case 'LLMNR': return service.llmnrFor(null);
      case 'MulticastDNS': return service.mdnsFor(null);
      case 'DNSOverTLS': return service.dnsOverTlsModeFor(null);
      case 'DNSSEC': return service.dnssecModeFor(null);
      default: return undefined;
    }
  };
  return singleObject('org.freedesktop.resolve1', RESOLVE1_MANAGER, read, { FlushCaches: () => { service.flushCaches(); return []; } }, 'org.freedesktop.resolve1.Manager');
}

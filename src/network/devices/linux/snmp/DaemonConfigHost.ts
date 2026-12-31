import { IPAddress, IPv6Address } from '../../../core/types';
import type { DialAddress } from '../../../tcp/dial';
import type { IpFamily } from '../../../tcp/TcpStack';
import { netSnmpMibSearchPath } from '../../../snmp/netsnmp/NetSnmpOid';
import type { TrapdConfigHost } from '../../../snmp/trapd/TrapdConfig';

export interface DaemonNames {
  addressesOf(name: string, family: IpFamily): readonly DialAddress[];
  lookupFailure(name: string): string;
  home(): string;
}

export function daemonConfigHost(names: DaemonNames): TrapdConfigHost {
  return {
    resolveHost: (name) => {
      const [address] = names.addressesOf(name, 'ipv4');
      return address instanceof IPAddress ? address : null;
    },
    resolveHost6: (name) => {
      const addresses = names.addressesOf(name, 'ipv6').filter((address) => address instanceof IPv6Address);
      return addresses.length > 0 ? addresses : { error: names.lookupFailure(name) };
    },
    mibSearchPath: () => netSnmpMibSearchPath(names.home()),
  };
}

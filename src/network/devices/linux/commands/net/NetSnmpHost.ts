import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { NetSnmpHost } from '@/network/snmp/netsnmp/NetSnmpClient';
import type { IPAddress } from '@/network/core/types';

export function linuxNetSnmpHost(ctx: LinuxCommandContext): NetSnmpHost {
  return {
    resolveHostname: (name) => ctx.net.resolveHostname(name),
    openSession: (processName) => ctx.net.openSnmpSession(processName),
    homeDirectory: () => {
      const users = ctx.executor.userMgr;
      return users.getUser(users.currentUser)?.home ?? '/root';
    },
    uptimeTicks: () => Math.floor(ctx.executor.lifecycle.uptimeSeconds() * 100),
    localAddress: (): IPAddress | null => {
      for (const port of ctx.net.getPorts().values()) {
        const address = port.getIPAddress();
        if (address !== null && address !== undefined) return address;
      }
      return null;
    },
  };
}

import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { NetSnmpHost } from '@/network/snmp/netsnmp/NetSnmpClient';

export function linuxNetSnmpHost(ctx: LinuxCommandContext): NetSnmpHost {
  return {
    resolveHostname: (name) => ctx.net.resolveHostname(name),
    openSession: (processName) => ctx.net.openSnmpSession(processName),
    homeDirectory: () => {
      const users = ctx.executor.userMgr;
      return users.getUser(users.currentUser)?.home ?? '/root';
    },
  };
}

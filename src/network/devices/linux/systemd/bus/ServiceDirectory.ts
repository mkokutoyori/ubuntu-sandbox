import type { LinuxCommandContext } from '../../commands/LinuxCommandContext';
import { activateBusUnit, NETWORK1, RESOLVE1 } from '../BusActivation';
import { busError, type BusError } from '../BusError';
import type { BusConnection } from '../SystemBus';
import type { BusService } from './BusObject';
import { daemonBusService } from './services/Daemon';
import { hostnameBusService } from './services/Hostname';
import { localeBusService } from './services/Locale';
import { loginBusService } from './services/Login';
import { ManagerBusService } from './services/Manager';
import { networkBusService } from './services/Network';
import { resolveBusService } from './services/Resolve';
import { timedateBusService } from './services/Timedate';

const SERVICE_UNKNOWN = 'org.freedesktop.DBus.Error.ServiceUnknown';
const NAME_HAS_NO_OWNER = 'org.freedesktop.DBus.Error.NameHasNoOwner';
const ACTIVATED_UNITS = { 'org.freedesktop.network1': NETWORK1, 'org.freedesktop.resolve1': RESOLVE1 } as const;

export interface ServiceRequest {
  readonly autoStart: boolean;
  readonly patient: boolean;
  readonly self: BusConnection;
}

function builtService(ctx: LinuxCommandContext, name: string, { patient, self }: ServiceRequest): BusService | null {
  const { executor } = ctx;
  switch (name) {
    case 'org.freedesktop.DBus': return daemonBusService(executor, self);
    case 'org.freedesktop.systemd1': return new ManagerBusService(executor, patient);
    case 'org.freedesktop.hostname1': return hostnameBusService(executor);
    case 'org.freedesktop.timedate1': return timedateBusService(executor);
    case 'org.freedesktop.locale1': return localeBusService(ctx);
    case 'org.freedesktop.login1': {
      const host = executor.loginHost();
      return host === null ? null : loginBusService(host);
    }
    case 'org.freedesktop.network1':
      ctx.net.publishNetworkdState();
      return networkBusService(ctx);
    case 'org.freedesktop.resolve1': return resolveBusService(ctx);
    default: return null;
  }
}

export function busServiceNamed(ctx: LinuxCommandContext, asked: string, request: ServiceRequest): BusService | BusError {
  const { systemBus } = ctx.executor;
  const owner = systemBus.ownerOf(asked);
  const name = asked.startsWith(':') ? owner?.names[0] ?? asked : asked;
  if (owner === null && asked !== 'org.freedesktop.DBus') {
    if (!request.autoStart) return busError(NAME_HAS_NO_OWNER, `Name "${asked}" does not exist`);
    if (!systemBus.isActivatable(asked)) return busError(SERVICE_UNKNOWN, `The name ${asked} was not provided by any .service files`);
    const unit = ACTIVATED_UNITS[asked as keyof typeof ACTIVATED_UNITS];
    const failure = unit === undefined ? null : activateBusUnit(ctx.executor, unit);
    if (failure !== null) return busError('org.freedesktop.systemd1.NoSuchUnit', failure);
  }
  return builtService(ctx, name, request) ?? busError(SERVICE_UNKNOWN, `The name ${asked} was not provided by any .service files`);
}

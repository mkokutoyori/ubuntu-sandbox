import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { __setOpenNoarchivelogBackupAllowed } from '@/terminal/subshells/rman/job/NoarchivelogBackupPolicy';
import {
  __assumeCarrierOnUncabledPorts, __setInterfacesBootShutdown, __setLegacyRouterPortCount,
} from '@/network/devices/inspection/InterfaceStatusView';

export function restoreProductionDefaults(): void {
  __assumeCarrierOnUncabledPorts(false);
  __setInterfacesBootShutdown(true);
  __setLegacyRouterPortCount(null);
  __setSuperuserIsOsdba(false);
  __setOpenNoarchivelogBackupAllowed(false);
}

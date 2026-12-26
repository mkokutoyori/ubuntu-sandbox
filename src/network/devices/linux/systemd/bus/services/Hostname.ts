import type { LinuxCommandExecutor } from '../../../LinuxCommandExecutor';
import { Hostnamed, type MachineInfoProperty } from '../../../hostnamed/Hostnamed';
import { hostnamedOf } from '../../../hostnamed/LinuxHostnamedPlatform';
import type { BusMethod, BusService } from '../BusObject';
import { HOSTNAME1 } from '../SystemdVtables';
import { singleObject } from '../SingleObject';

export function hostnameBusService(executor: LinuxCommandExecutor): BusService {
  const { kernel } = executor.identity;
  const daemon = hostnamedOf(executor);
  daemon.begin();
  const info = daemon.machineInfo();
  const system = daemon.osRelease();
  const hardware = daemon.hardware();
  const properties: Readonly<Record<string, string | null>> = {
    Hostname: daemon.kernelHostname(), StaticHostname: daemon.staticHostname(), PrettyHostname: info.PRETTY_HOSTNAME, DefaultHostname: daemon.defaultHostname(),
    HostnameSource: daemon.source(), IconName: daemon.iconName(), Chassis: daemon.chassis(), Deployment: info.DEPLOYMENT, Location: info.LOCATION,
    KernelName: kernel.sysname, KernelRelease: kernel.release, KernelVersion: kernel.version, OperatingSystemPrettyName: system.prettyName,
    OperatingSystemCPEName: system.cpeName, HomeURL: system.homeUrl, HardwareVendor: hardware.vendor, HardwareModel: hardware.model,
  };
  const setter = (set: (value: string, interactive: boolean) => ReturnType<Hostnamed['setHostname']>): BusMethod => ([value, interactive], caller) => (
    set(value as string, interactive === true || caller.interactive) ?? []);
  const machineInfo = (property: MachineInfoProperty): BusMethod => setter((value, interactive) => daemon.setMachineInfo(property, value, interactive));
  return singleObject('org.freedesktop.hostname1', HOSTNAME1, (name) => (name in properties ? properties[name] ?? '' : undefined), {
    SetHostname: setter((value, interactive) => daemon.setHostname(value, interactive)),
    SetStaticHostname: setter((value, interactive) => daemon.setStaticHostname(value, interactive)),
    SetPrettyHostname: machineInfo('PRETTY_HOSTNAME'), SetIconName: machineInfo('ICON_NAME'), SetChassis: machineInfo('CHASSIS'),
    SetDeployment: machineInfo('DEPLOYMENT'), SetLocation: machineInfo('LOCATION'),
  });
}

import type { CiscoRouter } from './CiscoRouter';
import type { EndHost } from './EndHost';
import type { Firewall } from './firewall/Firewall';
import type { LinuxMachine } from './LinuxMachine';
import type { Router } from './Router';
import type { Switch } from './Switch';
import type { WindowsPC } from './WindowsPC';
import type { WindowsServer } from './WindowsServer';

interface DeviceFamilies {
  CiscoRouter: CiscoRouter;
  EndHost: EndHost;
  Firewall: Firewall;
  LinuxMachine: LinuxMachine;
  Router: Router;
  Switch: Switch;
  WindowsPC: WindowsPC;
  WindowsServer: WindowsServer;
}

type FamilyName = keyof DeviceFamilies;
type FamilyClass<Name extends FamilyName> = abstract new (...args: never[]) => DeviceFamilies[Name];

const loadedFamilies = new Map<FamilyName, FamilyClass<FamilyName>>();

export function registerDeviceFamily<Name extends FamilyName>(name: Name, family: FamilyClass<Name>): void {
  loadedFamilies.set(name, family);
}

export function belongsTo<Name extends FamilyName>(name: Name, device: unknown): device is DeviceFamilies[Name] {
  const family = loadedFamilies.get(name);
  return family !== undefined && device instanceof family;
}

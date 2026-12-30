/**
 * Windows Service Manager — simulates Windows service lifecycle.
 *
 * Models realistic Windows services with:
 *   - Service states: Running, Stopped, Paused, StartPending, StopPending,
 *     PausePending, ContinuePending
 *   - Start types: Automatic, Manual, Disabled, AutomaticDelayedStart
 *   - Service dependencies (prevents stopping services with running dependents)
 *   - Service accounts: LocalSystem, LocalService, NetworkService
 *   - Pause/Resume support (only for services that declare it)
 *   - Built-in services matching real Windows defaults
 *   - Service creation/deletion with protection on built-in services
 */

import type { WindowsLogonFailureCause } from './events';
import { simulationDate } from '@/network/core/SystemClock';

import type { IEventBus } from '@/events/EventBus';
import { WIN32_MESSAGES } from './Win32Messages';
import type { ShippedService } from './server/shippedServices';

export type ServiceState =
  | 'Running' | 'Stopped' | 'Paused'
  | 'StartPending' | 'StopPending'
  | 'PausePending' | 'ContinuePending';

export type ServiceStartType =
  | 'Automatic' | 'AutomaticDelayedStart' | 'Manual' | 'Disabled'
  | 'Boot' | 'System';

export type ServiceType = 'WIN32_OWN_PROCESS' | 'WIN32_SHARE_PROCESS' | 'KERNEL_DRIVER';

/** One tier of `sc failure`'s `actions=` list. */
export type RecoveryActionType = 'restart' | 'run' | 'reboot' | 'none';

export interface RecoveryAction {
  type: RecoveryActionType;
  delayMs: number;
}

/** `sc failure <name> reset= <sec> actions= <tiers> command= <cmd>` state. */
export interface FailureActionsConfig {
  resetPeriodSec: number;
  /** actions[0] = 1st failure, actions[1] = 2nd, actions[n>=length] clamp to the last tier. */
  actions: RecoveryAction[];
  /** Command line for `run` tiers (`sc failure ... command= "..."`). */
  command?: string;
}

/** A callback invoked whenever a watched service's state changes — the
 *  primitive `Register-WmiEvent`'s `__InstanceModificationEvent` polling
 *  simulates on top of. */
export type ServiceInstanceWatcher = (evt: {
  previousState: ServiceState;
  newState: ServiceState;
  timestamp: Date;
}) => void;

export interface WindowsService {
  name: string;
  displayName: string;
  description: string;
  state: ServiceState;
  startType: ServiceStartType;
  serviceType: ServiceType;
  binaryPath: string;
  account: string;
  dependencies: string[];
  canPauseAndContinue: boolean;
  acceptsShutdown: boolean;
  /** Process name spawned when service runs (for process manager link) */
  processName: string;
  builtIn: boolean;
  /** Critical OS services that cannot be stopped */
  critical?: boolean;
  protected?: boolean;
  markedForDelete?: boolean;
  launchedImage?: string;
  imageShipped?: boolean;
}

export const SHARED_HOST_IMAGES: ReadonlySet<string> = new Set(['svchost.exe', 'lsass.exe']);

export function serviceImageOf(binaryPath: string, fallback: string): string {
  const match = /^\s*"?([^"]*?\.exe)(?=$|[\s"])/i.exec(binaryPath);
  return match ? match[1].slice(match[1].lastIndexOf('\\') + 1) : fallback;
}

const SHIPPED_IMAGES: Readonly<Record<string, string>> = {
  tcpip: 'C:\\Windows\\System32\\drivers\\tcpip.sys',
  afd: 'C:\\Windows\\System32\\drivers\\afd.sys',
  dhcp: 'C:\\Windows\\System32\\svchost.exe -k LocalServiceNetworkRestricted -p',
  dnscache: 'C:\\Windows\\System32\\svchost.exe -k NetworkService -p',
  iphlpsvc: 'C:\\Windows\\System32\\svchost.exe -k NetSvcs -p',
  netbt: 'C:\\Windows\\System32\\DRIVERS\\netbt.sys',
  rpcss: 'C:\\Windows\\System32\\svchost.exe -k rpcss -p',
  rpceptmapper: 'C:\\Windows\\System32\\svchost.exe -k RPCSS -p',
  samss: 'C:\\Windows\\System32\\lsass.exe',
  lanmanserver: 'C:\\Windows\\System32\\svchost.exe -k smbsvcs',
  lanmanworkstation: 'C:\\Windows\\System32\\svchost.exe -k NetworkService -p',
  mpssvc: 'C:\\Windows\\System32\\svchost.exe -k LocalServiceNoNetworkFirewall -p',
  eventlog: 'C:\\Windows\\System32\\svchost.exe -k LocalServiceNetworkRestricted -p',
  w32time: 'C:\\Windows\\System32\\svchost.exe -k LocalService',
  cryptsvc: 'C:\\Windows\\System32\\svchost.exe -k NetworkService -p',
  winmgmt: 'C:\\Windows\\System32\\svchost.exe -k netsvcs -p',
  termservice: 'C:\\Windows\\System32\\svchost.exe -k termsvcs',
  winrm: 'C:\\Windows\\System32\\svchost.exe -k NetworkService -p',
  wecsvc: 'C:\\Windows\\System32\\svchost.exe -k NetworkService -p',
  bthserv: 'C:\\Windows\\System32\\svchost.exe -k LocalService -p',
  lsm: 'C:\\Windows\\System32\\svchost.exe -k DcomLaunch -p',
  schedule: 'C:\\Windows\\System32\\svchost.exe -k netsvcs -p',
  audiosrv: 'C:\\Windows\\System32\\svchost.exe -k LocalServiceNetworkRestricted -p',
  themes: 'C:\\Windows\\System32\\svchost.exe -k netsvcs -p',
};

const LOCAL_SYSTEM = 'LocalSystem';

const shippedImageOf = (name: string): string => SHIPPED_IMAGES[name.toLowerCase()] ?? 'C:\\Windows\\System32\\svchost.exe -k netsvcs -p';

function accountOfImage(binaryPath: string): string {
  const group = /svchost\.exe -k (\S+)/i.exec(binaryPath)?.[1].toLowerCase() ?? '';
  if (/^localservice/.test(group)) return 'NT AUTHORITY\\LocalService';
  return ['networkservice', 'rpcss', 'termsvcs'].includes(group) ? 'NT AUTHORITY\\NetworkService' : LOCAL_SYSTEM;
}

export interface ServiceImageLocator {
  locate(binaryPath: string): string | null;
}

export interface ServiceLogonHost {
  knows(account: string): boolean;
  logOn(account: string, secret: string | null): WindowsLogonFailureCause | null;
  logOff(account: string): void;
}

const BUILTIN_SERVICE_ACCOUNT = /^(?:|localsystem|(?:nt authority\\)?(?:system|local ?service|network ?service)|nt service\\.+)$/i;

export function isBuiltinServiceAccount(account: string): boolean {
  return BUILTIN_SERVICE_ACCOUNT.test(account.trim());
}

export interface ServiceProcessHost {
  onServiceStarted(service: WindowsService): void;
  onServiceStopped(serviceName: string): void;
}

/** State codes for sc query output */
const STATE_CODES: Record<ServiceState, number> = {
  Stopped: 1, StartPending: 2, StopPending: 3,
  Running: 4, ContinuePending: 5, PausePending: 6, Paused: 7,
};

/** State names matching real sc.exe output */
const STATE_NAMES: Record<ServiceState, string> = {
  Stopped: 'STOPPED', StartPending: 'START_PENDING', StopPending: 'STOP_PENDING',
  Running: 'RUNNING', ContinuePending: 'CONTINUE_PENDING',
  PausePending: 'PAUSE_PENDING', Paused: 'PAUSED',
};

/** Type codes matching real sc.exe output */
const TYPE_CODES: Record<ServiceType, number> = {
  KERNEL_DRIVER: 1,
  WIN32_OWN_PROCESS: 10,
  WIN32_SHARE_PROCESS: 20,
};

/** Start type codes matching real sc.exe output */
export const START_TYPE_CODES: Record<ServiceStartType, number> = {
  Boot: 0, System: 1, Automatic: 2, AutomaticDelayedStart: 2,
  Manual: 3, Disabled: 4,
};

const WMI_START_MODES = ['Boot', 'System', 'Auto', 'Manual', 'Disabled'] as const;

export function wmiStartMode(startType: ServiceStartType): string {
  return WMI_START_MODES[START_TYPE_CODES[startType]];
}

export function wmiServiceState(state: ServiceState): string {
  return state.replace(/Pending$/, ' Pending');
}

export const ServiceControlError = {
  None: 0,
  FileNotFound: 2,
  AccessDenied: 5,
  DependentServicesRunning: 1051,
  InvalidServiceControl: 1052,
  ServiceAlreadyRunning: 1056,
  InvalidServiceAccount: 1057,
  ServiceDisabled: 1058,
  ServiceDoesNotExist: 1060,
  ServiceNotActive: 1062,
  ServiceLogonFailed: 1069,
  ServiceMarkedForDelete: 1072,
} as const;

export type ServiceControlError = typeof ServiceControlError[keyof typeof ServiceControlError];

/** Start type names for sc qc output */
const START_TYPE_NAMES: Record<ServiceStartType, string> = {
  Boot: 'BOOT_START', System: 'SYSTEM_START',
  Automatic: 'AUTO_START', AutomaticDelayedStart: 'AUTO_START (DELAYED)',
  Manual: 'DEMAND_START', Disabled: 'DISABLED',
};

/**
 * The registry's view of a service — `HKLM:\SYSTEM\CurrentControlSet\
 * Services\<name>`.
 *
 * A narrow port rather than the registry class itself, so this file does
 * not depend on the registry (and so nothing here can reach past the
 * three values the SCM actually projects).
 */
export interface ServiceRegistrySink {
  upsertServiceKey(
    name: string,
    fields: { objectName: string; startCode: number; imagePath: string },
  ): void;
  /** `sc delete` takes the key with it — the SCM reads that key on boot. */
  removeServiceKey(name: string): void;
}

/**
 * Write a service's key. The projection lives here, next to the service
 * it describes, because it has two callers that must not drift: the
 * device keeping the live hive coherent, and the topology serializer
 * deciding what in that hive is factory state rather than an operator's
 * doing.
 */
export function projectServiceIntoRegistry(sink: ServiceRegistrySink, svc: WindowsService): void {
  sink.upsertServiceKey(svc.name, {
    objectName: svc.account,
    startCode: START_TYPE_CODES[svc.startType] ?? 3,
    imagePath: svc.binaryPath,
  });
}

export class WindowsServiceManager {
  private services: Map<string, WindowsService> = new Map();
  /** Where this SCM's services show up in the registry — null until attached. */
  private registrySink: ServiceRegistrySink | null = null;
  /** Reactive sink — null until the device attaches its bus. */
  private bus: IEventBus | null = null;
  private deviceId = '';
  private processHost: ServiceProcessHost | null = null;
  private imageLocator: ServiceImageLocator | null = null;
  private logonHost: ServiceLogonHost | null = null;
  private readonly logonSecrets = new Map<string, string>();

  private readonly withdrawn = new Map<string, WindowsService>();
  private failureConfigs: Map<string, FailureActionsConfig> = new Map();
  private failureState: Map<string, { count: number; lastFailureAtMs: number }> = new Map();
  private pendingRecoveries: Array<{
    serviceName: string; dueAtMs: number; rank: number; action: RecoveryAction; command?: string;
  }> = [];

  private instanceWatchers: Map<string, { serviceName: string; cb: ServiceInstanceWatcher }> = new Map();
  private watcherSeq = 0;

  constructor() {
    this.initDefaults();
  }

  /**
   * Attach the device event bus so service lifecycle changes are published.
   * Reactive consumers — the System event-log projection and the socket-table
   * port projection — subscribe and keep their derived views coherent.
   */
  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
    bus.subscribe('device.power-on', (e) => {
      if (e.payload.id === deviceId) this.applyBootStartupPolicy();
    });
  }

  attachImageLocator(locator: ServiceImageLocator): void {
    this.imageLocator = locator;
  }

  private imageMissing(svc: WindowsService): boolean {
    return !svc.builtIn && !svc.imageShipped && this.imageLocator !== null && this.imageLocator.locate(svc.binaryPath) === null;
  }

  attachLogonHost(host: ServiceLogonHost): void {
    this.logonHost = host;
  }

  logonSecretOf(name: string): string | null {
    return this.logonSecrets.get(name.toLowerCase()) ?? null;
  }

  setLogonSecret(name: string, secret: string | null): void {
    if (secret === null) this.logonSecrets.delete(name.toLowerCase());
    else this.logonSecrets.set(name.toLowerCase(), secret);
  }

  accountRefusal(account: string): ServiceControlError {
    const known = isBuiltinServiceAccount(account) || this.logonHost === null || this.logonHost.knows(account);
    return known ? ServiceControlError.None : ServiceControlError.InvalidServiceAccount;
  }

  private logOnFailure(svc: WindowsService): WindowsLogonFailureCause | null {
    if (isBuiltinServiceAccount(svc.account)) return null;
    return this.logonHost?.logOn(svc.account, this.logonSecretOf(svc.name)) ?? null;
  }

  private logOff(svc: WindowsService): void {
    if (!isBuiltinServiceAccount(svc.account)) this.logonHost?.logOff(svc.account);
  }

  attachProcessHost(host: ServiceProcessHost): void {
    this.processHost = host;
  }

  /**
   * Attach the machine's registry, and project every service into it.
   *
   * `HKLM:\SYSTEM\CurrentControlSet\Services\<name>` is where the SCM's
   * configuration LIVES on a real Windows box — `sc qc` and `reg query`
   * are two readings of one fact, and they must not be able to disagree.
   * Writing through a sink held here rather than from a subscriber
   * outside is what guarantees that: a mutation cannot forget to
   * announce itself, because there is nothing to announce.
   */
  attachRegistrySink(sink: ServiceRegistrySink): void {
    this.registrySink = sink;
    for (const svc of this.services.values()) projectServiceIntoRegistry(sink, svc);
  }

  /** Re-project one service after a change to what the key carries. */
  private syncRegistry(name: string): void {
    if (!this.registrySink) return;
    const svc = this.services.get(name.toLowerCase());
    if (svc) projectServiceIntoRegistry(this.registrySink, svc);
  }

  /** Start types the SCM brings up unattended on boot, before any user logs on. */
  private static readonly AUTO_START_TYPES: ReadonlySet<ServiceStartType> = new Set([
    'Automatic', 'AutomaticDelayedStart', 'Boot', 'System',
  ]);

  /**
   * Real Windows boot: every service comes up from Stopped, then the SCM
   * starts whichever ones are configured Automatic/Boot/System. Manual and
   * Disabled services stay stopped until explicitly started — this is what
   * makes `Set-Service -StartupType Disabled` survive a reboot.
   */
  private applyBootStartupPolicy(): void {
    for (const svc of this.services.values()) {
      const target = WindowsServiceManager.AUTO_START_TYPES.has(svc.startType) ? 'Running' : 'Stopped';
      const launches = target === 'Running' && (svc.state !== 'Running' || !svc.builtIn);
      const refused = launches && !this.imageMissing(svc) ? this.logOnFailure(svc) : null;
      if (refused !== null) this.failAtBoot(svc, refused);
      else if (target === 'Running' && this.imageMissing(svc)) this.failAtBoot(svc);
      else if (svc.state !== target) this.applyRunning(svc, target === 'Running');
      else if (target === 'Running' && !svc.builtIn && !svc.imageShipped) this.relaunch(svc);
    }
  }

  private failAtBoot(svc: WindowsService, refused: WindowsLogonFailureCause | null = null): void {
    if (svc.state === 'Running') this.processHost?.onServiceStopped(svc.name);
    svc.state = 'Stopped';
    this.publishStartFailed(svc, refused);
  }

  private relaunch(svc: WindowsService): void {
    this.processHost?.onServiceStopped(svc.name);
    this.processHost?.onServiceStarted(this.asLaunched(svc));
  }

  private applyRunning(svc: WindowsService, running: boolean): void {
    const prev = svc.state;
    svc.state = running ? 'Running' : 'Stopped';
    if (running) this.processHost?.onServiceStarted(this.asLaunched(svc));
    else {
      this.processHost?.onServiceStopped(svc.name);
      this.logOff(svc);
    }
    this.publishServiceState(svc, running);
    this.notifyWatchers(svc, prev);
    if (!running && svc.markedForDelete) this.forget(svc);
  }

  private asLaunched(svc: WindowsService): WindowsService {
    const image = svc.builtIn ? null : this.imageLocator?.locate(svc.binaryPath) ?? null;
    return image === null ? svc : { ...svc, launchedImage: image, processName: image.slice(image.lastIndexOf('\\') + 1) };
  }

  private forget(svc: WindowsService): void {
    this.services.delete(svc.name.toLowerCase());
    this.setLogonSecret(svc.name, null);
    this.registrySink?.removeServiceKey(svc.name);
  }

  shipServices(shipped: readonly ShippedService[], onDemand: readonly string[]): void {
    for (const { name, displayName, description, startType, binaryPath } of shipped) {
      const ownProcess = !SHARED_HOST_IMAGES.has(serviceImageOf(binaryPath, 'svchost.exe').toLowerCase());
      this.addService(name, displayName, description, {
        startType, binaryPath, state: 'Stopped', processName: serviceImageOf(binaryPath, 'svchost.exe'),
        serviceType: ownProcess ? 'WIN32_OWN_PROCESS' : 'WIN32_SHARE_PROCESS',
      });
      if (startType === 'Automatic') this.shipRunning(name);
    }
    for (const name of onDemand) {
      const svc = this.services.get(name.toLowerCase());
      if (svc === undefined) continue;
      svc.startType = 'Manual';
      svc.state = 'Stopped';
      this.processHost?.onServiceStopped(svc.name);
      this.syncRegistry(name);
    }
  }

  shipRunning(name: string): void {
    const svc = this.services.get(name.toLowerCase());
    if (svc === undefined) return;
    svc.startType = 'Automatic';
    svc.state = 'Running';
    this.processHost?.onServiceStarted(svc);
    this.syncRegistry(name);
  }

  private publishControlSent(svc: WindowsService, control: 'start' | 'stop' | 'pause' | 'continue'): void {
    this.bus?.publish({
      topic: 'windows.service.control-sent',
      payload: { deviceId: this.deviceId, serviceName: svc.name, displayName: svc.displayName, control },
    });
  }

  private publishStartFailed(svc: WindowsService, refused: WindowsLogonFailureCause | null = null): void {
    const reason = refused === null ? ServiceControlError.FileNotFound : ServiceControlError.ServiceLogonFailed;
    this.bus?.publish({
      topic: 'windows.service.start-failed',
      payload: { deviceId: this.deviceId, serviceName: svc.name, displayName: svc.displayName, reason: WIN32_MESSAGES.get(reason)!,
        ...(refused === null ? {} : { logon: { account: svc.account, cause: refused } }),
      },
    });
  }

  /** Publish a service-lifecycle event on the central bus. */
  private publishServiceState(svc: WindowsService, running: boolean): void {
    this.bus?.publish({
      topic: running ? 'windows.service.started' : 'windows.service.stopped',
      payload: {
        deviceId: this.deviceId,
        serviceName: svc.name,
        displayName: svc.displayName,
        running,
      },
    });
  }

  private initDefaults(): void {
    const svc = (
      name: string, displayName: string, desc: string,
      opts: Partial<Pick<WindowsService, 'startType' | 'dependencies' | 'canPauseAndContinue'
        | 'acceptsShutdown' | 'processName' | 'account' | 'serviceType' | 'state' | 'critical' | 'protected' | 'binaryPath'>> = {}
    ) => {
      this.services.set(name.toLowerCase(), {
        name, displayName, description: desc,
        state: opts.state ?? 'Running',
        startType: opts.startType ?? 'Automatic',
        serviceType: opts.serviceType ?? 'WIN32_SHARE_PROCESS',
        binaryPath: opts.binaryPath ?? shippedImageOf(name),
        account: opts.account ?? accountOfImage(opts.binaryPath ?? shippedImageOf(name)),
        dependencies: opts.dependencies ?? [],
        canPauseAndContinue: opts.canPauseAndContinue ?? false,
        acceptsShutdown: opts.acceptsShutdown ?? true,
        processName: opts.processName ?? 'svchost.exe',
        builtIn: true,
        critical: opts.critical ?? false,
        protected: opts.protected ?? false,
      });
    };

    // Core networking
    svc('Tcpip', 'TCP/IP Protocol Driver', 'TCP/IP Protocol Driver',
      { serviceType: 'KERNEL_DRIVER', startType: 'Boot', account: '', processName: 'System', acceptsShutdown: false });
    svc('Afd', 'Ancillary Function Driver for Winsock', 'Winsock helper',
      { serviceType: 'KERNEL_DRIVER', startType: 'System', account: '', processName: 'System', acceptsShutdown: false });
    svc('Dhcp', 'DHCP Client', 'Registers and updates IP addresses and DNS records for this computer. If you stop this service, this computer doesn\'t receive dynamic IP addresses and DNS updates. If you disable this service, then any services that explicitly depend on it are unable to start.',
      { dependencies: ['Afd', 'Tcpip'], account: 'NT Authority\\LocalService' });
    svc('Dnscache', 'DNS Client', 'The DNS Client service (dnscache) caches Domain Name System (DNS) names and registers the full computer name for this computer. If you stop this service, the dnscache continues to resolve DNS names. However, the results of DNS name queries aren\'t cached, so the computer\'s name isn\'t registered. If you disable this service, any services that explicitly depend on it don\'t start.',
      { dependencies: ['Tcpip'], account: 'NT AUTHORITY\\NetworkService' });
    svc('iphlpsvc', 'IP Helper', 'Provides tunnel connectivity using IPv6 transition technologies (6to4, ISATAP, Port Proxy, and Teredo) and IP-HTTPS. If you stop this service, the computer loses the enhanced connectivity benefits that these technologies offer.',
      { dependencies: ['RpcSs', 'Tcpip'], account: 'LocalSystem' });
    svc('NetBT', 'NetBT', 'NetBIOS over TCP/IP',
      { serviceType: 'KERNEL_DRIVER', startType: 'System', dependencies: ['Tcpip'], account: '', processName: 'System', acceptsShutdown: false });

    // RPC (many services depend on this)
    svc('RpcSs', 'Remote Procedure Call (RPC)', 'The RPCSS service is the Service Control Manager for COM and DCOM servers. It performs object activations requests, object exporter resolutions and distributed garbage collection for COM and DCOM servers. If you stop or disable this service, programs using COM or DCOM stop functioning properly. We highly recommend that you leave the RPCSS service running.',
      { account: 'NT AUTHORITY\\NetworkService' });
    svc('RpcEptMapper', 'RPC Endpoint Mapper', 'Resolves Remote Procedure Call (RPC) interfaces identifiers to transport endpoints. If you stop or disable this service, programs using RPC services stop functioning properly.',
      { account: 'NT AUTHORITY\\NetworkService' });

    // Security
    svc('SamSs', 'Security Accounts Manager', 'The startup of this service signals other services that the Security Accounts Manager (SAM) is ready to accept requests. Disabling this service prevents the system from notifying other services when the SAM is ready, which can prevent those services from starting correctly. You shouldn\'t disable this service.',
      { dependencies: ['RpcSs'], account: 'LocalSystem' });

    // Network sharing
    svc('LanmanServer', 'Server', 'Supports file, print, and named-pipe sharing over the network for this computer. If you stop this service, these functions become unavailable. If you disable this service, any services that explicitly depend on it become unable to start.',
      { dependencies: ['SamSs'], canPauseAndContinue: true, account: 'LocalSystem' });
    svc('LanmanWorkstation', 'Workstation', 'Creates and maintains client network connections to remote servers using the SMB protocol. If you stop this service, these connections will be unavailable. If you disable this service, any services that explicitly depend on it become unable to start.',
      { account: 'NT AUTHORITY\\NetworkService' });

    // Firewall
    svc('mpssvc', 'Windows Defender Firewall', 'Windows Firewall protects your computer by preventing unauthorized users from gaining access to your computer through the Internet or a network.',
      { dependencies: ['RpcSs'], account: 'NT AUTHORITY\\LocalService' });

    const defender = { startType: 'Automatic', serviceType: 'WIN32_OWN_PROCESS', protected: true } as const;
    svc('WinDefend', 'Microsoft Defender Antivirus Service', 'Helps protect users from malware and other potentially unwanted software.',
      { ...defender, dependencies: ['RpcSs'], account: 'LocalSystem', processName: 'MsMpEng.exe',
        binaryPath: '"C:\\Program Files\\Windows Defender\\MsMpEng.exe"' });

    // Event log
    svc('EventLog', 'Windows Event Log', 'This service manages events and event logs. It supports logging events, querying events, subscribing to events, archiving event logs, and managing event metadata. Windows Event Log can display events in both XML and plaintext format. Stopping this service may compromise system security and reliability.',
      { account: 'NT AUTHORITY\\LocalService' });

    // Time
    svc('W32Time', 'Windows Time', 'Maintains date and time synchronization on all clients and servers in the network. If you stop this service, date and time synchronization will be unavailable. If you disable this service, any services that explicitly depend on it become unable to start.',
      { account: 'NT AUTHORITY\\LocalService' });

    // Cryptography
    svc('CryptSvc', 'Cryptographic Services', 'Provides three management services: Catalog Database Service, which confirms the signatures of Windows files and allows new programs to be installed; Protected Root Service, which adds and removes Trusted Root Certification Authority certificates from this computer; and Automatic Root Certificate Update Service, which retrieves root certificates from Windows Update and enable scenarios such as SSL. If you stop this service, these management services are unable to function properly and any services that explicitly depend on it are unable to start.',
      { dependencies: ['RpcSs'], account: 'NT AUTHORITY\\NetworkService' });

    // Management
    svc('Winmgmt', 'Windows Management Instrumentation', 'Provides a common interface and object model to access management information about operating system, devices, applications and services. If you stop this service, most Windows-based software will not function properly. If you disable this service, any services that explicitly depend on it become unable to start.',
      { dependencies: ['RpcSs'], account: 'LocalSystem' });
    svc('TermService', 'Remote Desktop Services',
      'Allows users to connect interactively to a remote computer. Remote Desktop and Remote Desktop Session Host Server depend on this service. To prevent remote use of this computer, clear the checkboxes on the Remote tab of the System properties control panel item.',
      { dependencies: ['RpcSs'], account: 'NT AUTHORITY\\NetworkService' });
    svc('WinRM', 'Windows Remote Management (WS-Management)',
      'Windows Remote Management (WinRM) service implements the WS-Management protocol for remote management. WS-Management is a standard web services protocol used for remote software and hardware management. The WinRM service listens on the network for WS-Management requests and processes them. The WinRM Service needs to be configured with a listener using winrm.cmd command line tool or through Group Policy in order for it to listen over the network. The WinRM service provides access to WMI data and enables event collection. Event collection and subscription to events require that the service is running. WinRM messages use HTTP and HTTPS as transports. The WinRM service does not depend on IIS but is preconfigured to share a port with IIS on the same machine. The WinRM service reserves the /wsman URL prefix. To prevent conflicts with IIS, administrators should ensure that any websites hosted on IIS do not use the /wsman URL prefix.',
      { dependencies: ['RpcSs'], startType: 'Manual', state: 'Stopped', account: 'NT AUTHORITY\\NetworkService' });

    // Windows Event Collector — subscription-based centralized event
    // forwarding (WEF/WEC, PRD-Wecutil.md § 2.1 P1). Manual/Stopped by
    // default, same as WinRM, until `wecutil qc` (or a manual
    // Set-Service/Start-Service) configures it.
    svc('Wecsvc', 'Windows Event Collector',
      'This service manages persistent subscriptions to events from remote sources that support the Windows Server Management protocol. Event sources include Windows Vista event logs and hardware and IPMI-enabled event sources. The service stores forwarded events in a local Event Log. If you stop or disable this service, the system can\'t create event subscriptions or accept forwarded events.',
      { dependencies: ['WinRM'], startType: 'Manual', state: 'Stopped', account: 'NT AUTHORITY\\NetworkService' });

    // Bluetooth
    svc('bthserv', 'Bluetooth Support Service', 'The Bluetooth service supports discovery and association of remote Bluetooth devices. Stopping or disabling this service may cause already installed Bluetooth devices to fail to operate properly and prevent new devices from being discovered or associated.',
      { startType: 'Manual', state: 'Stopped', account: 'NT AUTHORITY\\LocalService' });

    svc('LSM', 'Local Session Manager', 'Core Windows Service that manages local user sessions. Stopping or disabling this service causes system instability.', { critical: true });

    // Print
    svc('Spooler', 'Print Spooler', 'This service spools print jobs and handles interaction with the printer. If you turn off this service, you can\'t print or see your printers.',
      { dependencies: ['RpcSs'], canPauseAndContinue: true,
        processName: 'spoolsv.exe', binaryPath: 'C:\\Windows\\System32\\spoolsv.exe',
        account: 'LocalSystem', serviceType: 'WIN32_OWN_PROCESS' } as any);

    // Task scheduler
    svc('Schedule', 'Task Scheduler', 'Lets users configure and schedule automated tasks on this computer. The service also hosts multiple Windows system-critical tasks. If you stop or disable this service, these tasks don\'t run at their scheduled times, and any services that explicitly depend on it become unable to start.',
      { dependencies: ['RpcSs'], account: 'LocalSystem' });

    // OpenSSH SSH Server — inbound `ssh` / SFTP transport on port 22.
    svc('sshd', 'OpenSSH SSH Server',
      'SSH protocol based service to provide secure encrypted communications between two untrusted hosts over an insecure network.',
      {
        dependencies: ['RpcSs'], processName: 'sshd.exe',
        binaryPath: 'C:\\Windows\\System32\\OpenSSH\\sshd.exe',
        account: 'LocalSystem', serviceType: 'WIN32_OWN_PROCESS',
      });

    svc('ssh-agent', 'OpenSSH Authentication Agent',
      'Agent to hold private keys used for public key authentication.',
      {
        startType: 'Disabled', state: 'Stopped', processName: 'ssh-agent.exe',
        binaryPath: 'C:\\Windows\\System32\\OpenSSH\\ssh-agent.exe',
        account: 'LocalSystem', serviceType: 'WIN32_OWN_PROCESS',
      });

    const onDemand = { startType: 'Manual', state: 'Stopped', account: 'LocalSystem' } as const;
    svc('wuauserv', 'Windows Update', 'Enables the detection, download, and installation of updates for Windows and other programs. If you disable this service, users of this computer will not be able to use Windows Update or its automatic updating feature, and programs will not be able to use the Windows Update Agent (WUA) API.',
      { ...onDemand, dependencies: ['RpcSs'], binaryPath: 'C:\\Windows\\system32\\svchost.exe -k netsvcs -p' });
    svc('BITS', 'Background Intelligent Transfer Service', 'Transfers files in the background using idle network bandwidth. If the service is disabled, then any applications that depend on BITS, such as Windows Update or MSN Explorer, are unable to automatically download programs and other information.',
      { ...onDemand, dependencies: ['RpcSs'], binaryPath: 'C:\\Windows\\System32\\svchost.exe -k netsvcs -p' });
    svc('UsoSvc', 'Update Orchestrator Service', 'Manages Windows Updates. If stopped, your devices will not be able to download and install latest updates.',
      { ...onDemand, dependencies: ['RpcSs'], binaryPath: 'C:\\Windows\\system32\\svchost.exe -k netsvcs -p' });
    svc('TrustedInstaller', 'Windows Modules Installer', 'Enables installation, modification, and removal of Windows updates and optional components. If you disable this service, install or uninstall of Windows updates might fail for this computer.',
      { ...onDemand, dependencies: [], processName: 'TrustedInstaller.exe', serviceType: 'WIN32_OWN_PROCESS',
        binaryPath: 'C:\\Windows\\servicing\\TrustedInstaller.exe' });

    // Audio
    svc('AudioSrv', 'Windows Audio', 'Manages audio for Windows-based programs. If you stop this service, audio devices and effects stop functioning properly. If you disable this service, any services that explicitly depend on it become unable to start.',
      { dependencies: ['RpcSs'], account: 'NT AUTHORITY\\LocalService' });

    // Themes
    svc('Themes', 'Themes', 'Provides user experience theme management.',
      { account: 'LocalSystem' });
  }

  /**
   * Register a service after construction — real Windows' SCM gains new
   * services when a role/feature is installed (e.g. `NTDS`/`Netlogon`/`Kdc`
   * at `Install-ADDSForest` promotion, PRD-Windows-Server.md §5 P6).
   * Defaults mirror the private `svc()` seeding helper. No-op if a service
   * with that name is already registered.
   */
  addService(
    name: string, displayName: string, description: string,
    opts: Partial<Pick<WindowsService, 'startType' | 'dependencies' | 'canPauseAndContinue'
      | 'acceptsShutdown' | 'processName' | 'account' | 'serviceType' | 'state' | 'critical' | 'protected' | 'binaryPath'>> = {},
  ): void {
    if (this.services.has(name.toLowerCase())) return;
    this.services.set(name.toLowerCase(), {
      name, displayName, description,
      state: opts.state ?? 'Running',
      startType: opts.startType ?? 'Automatic',
      serviceType: opts.serviceType ?? 'WIN32_SHARE_PROCESS',
      binaryPath: opts.binaryPath ?? shippedImageOf(name),
      account: opts.account ?? accountOfImage(opts.binaryPath ?? shippedImageOf(name)),
      dependencies: opts.dependencies ?? [],
      canPauseAndContinue: opts.canPauseAndContinue ?? false,
      acceptsShutdown: opts.acceptsShutdown ?? true,
      processName: opts.processName ?? 'svchost.exe',
      builtIn: true,
      critical: opts.critical ?? false,
      protected: opts.protected ?? false,
    });
    // A role/feature install adds services after boot — their keys have to
    // appear too, exactly as `sc create`'s does.
    this.syncRegistry(name);
  }

  // ─── Queries ─────────────────────────────────────────────────────

  getService(name: string): WindowsService | undefined {
    return this.services.get(name.toLowerCase());
  }

  getAllServices(): WindowsService[] {
    return [...this.services.values()];
  }

  getRunningServices(): WindowsService[] {
    return this.getAllServices().filter(s => s.state === 'Running');
  }

  isStarted(name: string): boolean {
    const state = this.services.get(name.toLowerCase())?.state;
    return state === 'Running' || state === 'Paused';
  }

  /** Get services that depend on the given service */
  getDependents(serviceName: string): WindowsService[] {
    const lower = serviceName.toLowerCase();
    return this.getAllServices().filter(s =>
      s.dependencies.some(d => d.toLowerCase() === lower)
    );
  }

  /** Get running dependents (blocks stop) */
  getRunningDependents(serviceName: string): WindowsService[] {
    return this.getDependents(serviceName).filter(s => s.state !== 'Stopped');
  }

  /**
   * Full transitive closure of services that depend on the given service,
   * directly or through another dependent — what `services.msc`'s
   * "Dependencies" tab and `sc enumdepend` show, and what `DependentServices`
   * on a real `Get-Service` result reports.
   */
  getAllDependents(serviceName: string): WindowsService[] {
    const seen = new Set<string>();
    const out: WindowsService[] = [];
    const queue = [serviceName];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const dep of this.getDependents(current)) {
        const key = dep.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(dep);
        queue.push(dep.name);
      }
    }
    return out;
  }

  /** Get all hosted service names for a given process name */
  getServicesForProcess(processName: string): string[] {
    const lower = processName.toLowerCase();
    return this.getAllServices()
      .filter(s => s.processName.toLowerCase() === lower && s.state === 'Running')
      .map(s => s.name);
  }

  // ─── State Transitions ──────────────────────────────────────────

  startRefusal(name: string, isAdmin: boolean): ServiceControlError {
    if (!isAdmin) return ServiceControlError.AccessDenied;
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return ServiceControlError.ServiceDoesNotExist;
    if (svc.state === 'Running') return ServiceControlError.ServiceAlreadyRunning;
    if (svc.markedForDelete) return ServiceControlError.ServiceMarkedForDelete;
    if (svc.startType === 'Disabled') return ServiceControlError.ServiceDisabled;
    if (this.imageMissing(svc)) return ServiceControlError.FileNotFound;
    return ServiceControlError.None;
  }

  resumeRestored(name: string): void {
    const svc = this.services.get(name.toLowerCase());
    if (svc !== undefined && this.startRefusal(name, true) === ServiceControlError.None) this.applyRunning(svc, true);
  }

  startService(name: string, isAdmin: boolean): string {
    const refusal = this.startRefusal(name, isAdmin);
    if (refusal === ServiceControlError.AccessDenied) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist. [SC] OpenService FAILED 1060.`;
    switch (refusal) {
      case ServiceControlError.ServiceAlreadyRunning: return `An instance of the service is already running.`;
      case ServiceControlError.ServiceDisabled: return `The service cannot be started because it is disabled.`;
      case ServiceControlError.ServiceMarkedForDelete: return WIN32_MESSAGES.get(ServiceControlError.ServiceMarkedForDelete)!;
      case ServiceControlError.FileNotFound:
        this.publishStartFailed(svc);
        return WIN32_MESSAGES.get(ServiceControlError.FileNotFound)!;
    }
    const refused = this.logOnFailure(svc);
    if (refused !== null) {
      this.publishStartFailed(svc, refused);
      return WIN32_MESSAGES.get(ServiceControlError.ServiceLogonFailed)!;
    }
    this.publishControlSent(svc, 'start');
    this.applyRunning(svc, true);
    return '';
  }

  stopRefusal(name: string, isAdmin: boolean): ServiceControlError {
    if (!isAdmin) return ServiceControlError.AccessDenied;
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return ServiceControlError.ServiceDoesNotExist;
    if (svc.protected) return ServiceControlError.AccessDenied;
    if (svc.critical) return ServiceControlError.InvalidServiceControl;
    if (svc.state === 'Stopped') return ServiceControlError.ServiceNotActive;
    if (this.getRunningDependents(svc.name).length > 0) return ServiceControlError.DependentServicesRunning;
    return ServiceControlError.None;
  }

  stopService(name: string, isAdmin: boolean): string {
    const refusal = this.stopRefusal(name, isAdmin);
    if (refusal === ServiceControlError.AccessDenied) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist. [SC] OpenService FAILED 1060.`;
    switch (refusal) {
      case ServiceControlError.InvalidServiceControl: return `Cannot stop ${svc.name}: This is a critical system service.`;
      case ServiceControlError.ServiceNotActive: return `The service has not been started.`;
      case ServiceControlError.DependentServicesRunning: {
        const depNames = this.getRunningDependents(svc.name).map(d => d.displayName).join(', ');
        return `Cannot stop ${svc.displayName} because dependent services are running: ${depNames}.`;
      }
    }

    this.publishControlSent(svc, 'stop');
    this.applyRunning(svc, false);
    return '';
  }

  /**
   * `Stop-Service -Force` / `Restart-Service -Force` semantics: stop every
   * running dependent first (deepest dependents before their prerequisites),
   * then the target itself — the exact reverse of Windows' start order.
   */
  stopServiceCascade(name: string, isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist. [SC] OpenService FAILED 1060.`;
    for (const dep of this.getRunningDependents(svc.name)) {
      this.stopServiceCascade(dep.name, isAdmin);
    }
    return this.stopService(name, isAdmin);
  }

  // ─── Recovery actions (`sc failure` / crash detection) ───────────

  setFailureConfig(name: string, config: FailureActionsConfig, isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    this.failureConfigs.set(name.toLowerCase(), config);
    return '';
  }

  getFailureConfig(name: string): FailureActionsConfig | undefined {
    return this.failureConfigs.get(name.toLowerCase());
  }

  getFailureCount(name: string): number {
    return this.failureState.get(name.toLowerCase())?.count ?? 0;
  }

  /**
   * The service's hosting process died out from under it — a crash, not a
   * graceful `Stop-Service`. Bumps the failure rank (resetting it first if
   * more than `resetPeriodSec` elapsed since the last failure), fires the
   * 7034 "unexpectedly terminated" notification, and schedules whichever
   * recovery tier that rank selects (clamped to the last configured tier).
   */
  recordCrash(name: string, nowMs: number): void {
    const key = name.toLowerCase();
    const svc = this.services.get(key);
    if (!svc) return;
    const prev = svc.state;
    svc.state = 'Stopped';
    this.notifyWatchers(svc, prev);

    const cfg = this.failureConfigs.get(key);
    const resetMs = (cfg?.resetPeriodSec ?? 0) * 1000;
    const prior = this.failureState.get(key);
    const withinWindow = !!prior && resetMs > 0 && (nowMs - prior.lastFailureAtMs) <= resetMs;
    const count = withinWindow ? prior!.count + 1 : 1;
    this.failureState.set(key, { count, lastFailureAtMs: nowMs });

    const planned = cfg && cfg.actions.length > 0 ? cfg.actions[Math.min(count - 1, cfg.actions.length - 1)] : undefined;
    const action = planned === undefined || planned.type === 'none' ? undefined : planned;
    this.bus?.publish({
      topic: 'windows.service.crashed',
      payload: {
        deviceId: this.deviceId, serviceName: svc.name, displayName: svc.displayName, failureCount: count,
        ...(action === undefined ? {} : { recovery: { action: action.type as 'restart' | 'run' | 'reboot', delayMs: action.delayMs } }),
      },
    });

    if (action === undefined || cfg === undefined) return;
    this.pendingRecoveries.push({
      serviceName: svc.name, dueAtMs: nowMs + action.delayMs, rank: count, action, command: cfg.command,
    });
  }

  advanceRecoveryTimers(nowMs: number): void {
    const due = this.pendingRecoveries.filter(r => r.dueAtMs <= nowMs);
    if (due.length === 0) return;
    this.pendingRecoveries = this.pendingRecoveries.filter(r => r.dueAtMs > nowMs);
    for (const r of due) {
      const svc = this.services.get(r.serviceName.toLowerCase());
      if (!svc) continue;
      if (r.action.type === 'restart') {
        const refused = this.logOnFailure(svc);
        if (refused === null) this.applyRunning(svc, true);
        else this.publishStartFailed(svc, refused);
      } else if (r.action.type === 'run') {
        this.bus?.publish({
          topic: 'windows.service.recovery-run',
          payload: { deviceId: this.deviceId, serviceName: svc.name, command: r.command ?? '', rank: r.rank },
        });
      }
    }
  }

  // ─── WMI instance watchers (`Register-WmiEvent` primitive) ───────

  /** Subscribe to state transitions of one service. Returns a subscription id. */
  registerInstanceWatcher(serviceName: string, cb: ServiceInstanceWatcher): string {
    const id = `wmi-${++this.watcherSeq}`;
    this.instanceWatchers.set(id, { serviceName: serviceName.toLowerCase(), cb });
    return id;
  }

  unregisterInstanceWatcher(id: string): void {
    this.instanceWatchers.delete(id);
  }

  private notifyWatchers(svc: WindowsService, previousState: ServiceState): void {
    if (previousState === svc.state) return;
    for (const w of this.instanceWatchers.values()) {
      if (w.serviceName !== svc.name.toLowerCase()) continue;
      w.cb({ previousState, newState: svc.state, timestamp: simulationDate() });
    }
  }

  pauseService(name: string, isAdmin: boolean): ServiceControlError {
    const refusal = this.pauseControlRefusal(name, isAdmin);
    const svc = this.services.get(name.toLowerCase());
    if (refusal !== ServiceControlError.None || svc === undefined) return refusal;
    if (svc.state === 'Paused') return ServiceControlError.None;
    const prev = svc.state;
    svc.state = 'Paused';
    this.publishControlSent(svc, 'pause');
    this.bus?.publish({
      topic: 'windows.service.paused',
      payload: { deviceId: this.deviceId, serviceName: svc.name, displayName: svc.displayName, running: false },
    });
    this.notifyWatchers(svc, prev);
    return ServiceControlError.None;
  }

  private pauseControlRefusal(name: string, isAdmin: boolean): ServiceControlError {
    if (!isAdmin) return ServiceControlError.AccessDenied;
    const svc = this.services.get(name.toLowerCase());
    if (svc === undefined) return ServiceControlError.ServiceDoesNotExist;
    if (svc.state === 'Stopped') return ServiceControlError.ServiceNotActive;
    return svc.canPauseAndContinue ? ServiceControlError.None : ServiceControlError.InvalidServiceControl;
  }

  resumeService(name: string, isAdmin: boolean): ServiceControlError {
    const refusal = this.pauseControlRefusal(name, isAdmin);
    const svc = this.services.get(name.toLowerCase());
    if (refusal !== ServiceControlError.None || svc === undefined) return refusal;
    if (svc.state === 'Running') return ServiceControlError.None;
    const prev = svc.state;
    svc.state = 'Running';
    this.publishControlSent(svc, 'continue');
    this.bus?.publish({
      topic: 'windows.service.resumed',
      payload: { deviceId: this.deviceId, serviceName: svc.name, displayName: svc.displayName, running: true },
    });
    this.notifyWatchers(svc, prev);
    return ServiceControlError.None;
  }

  // ─── Configuration ──────────────────────────────────────────────

  setStartType(name: string, startType: ServiceStartType, isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    if (svc.protected) return 'Access is denied.';
    const previous = svc.startType;
    svc.startType = startType;
    if (previous !== startType) {
      this.bus?.publish({
        topic: 'windows.service.start-type-changed',
        payload: { deviceId: this.deviceId, serviceName: svc.name, displayName: svc.displayName, previous, current: startType },
      });
    }
    // The `Start` value IS this setting on a real machine; leaving it
    // behind is what made `sc qc` and `reg query` contradict each other.
    this.syncRegistry(name);
    return '';
  }

  setDependencies(name: string, dependencies: string[], isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    svc.dependencies = dependencies;
    return '';
  }

  setDisplayName(name: string, displayName: string, isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    svc.displayName = displayName;
    return '';
  }

  setBinaryPath(name: string, binaryPath: string, isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    if (svc.protected) return 'Access is denied.';
    svc.binaryPath = binaryPath;
    svc.processName = serviceImageOf(binaryPath, svc.processName);
    this.syncRegistry(name);
    return '';
  }

  setDescription(name: string, description: string, isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    svc.description = description;
    return '';
  }

  /**
   * `sc config <name> obj= "<account>"` — changes the service's logon
   * account. Announces the change (with the previous value and who made it)
   * so the registry-sync projection and the security-audit trail (4657)
   * stay coherent with the live service state.
   */
  setAccount(name: string, account: string, isAdmin: boolean, changedBy: string, secret: string | null = null): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    if (svc.protected) return 'Access is denied.';
    const previousAccount = svc.account;
    svc.account = account;
    this.setLogonSecret(name, secret);
    this.syncRegistry(name);
    this.bus?.publish({
      topic: 'windows.service.account-changed',
      payload: {
        deviceId: this.deviceId, serviceName: svc.name, displayName: svc.displayName,
        previousAccount, newAccount: account, changedBy,
      },
    });
    return '';
  }

  // ─── Create / Delete ────────────────────────────────────────────

  createService(name: string, opts: {
    binaryPath: string; displayName?: string; description?: string;
    startType?: ServiceStartType; account?: string; dependencies?: string[]; imageShipped?: boolean; logonSecret?: string;
  }, isAdmin: boolean, installedBy: string = 'NT AUTHORITY\\SYSTEM'): string {
    if (!isAdmin) return 'Access is denied.';
    const existing = this.services.get(name.toLowerCase());
    if (existing) return WIN32_MESSAGES.get(existing.markedForDelete ? ServiceControlError.ServiceMarkedForDelete : 1073)!;
    const displayName = opts.displayName ?? name;
    const account = opts.account ?? 'LocalSystem';
    const image = serviceImageOf(opts.binaryPath, name.toLowerCase() + '.exe');
    this.services.set(name.toLowerCase(), {
      name,
      displayName,
      description: opts.description ?? '',
      state: 'Stopped',
      startType: opts.startType ?? 'Manual',
      serviceType: SHARED_HOST_IMAGES.has(image.toLowerCase()) ? 'WIN32_SHARE_PROCESS' : 'WIN32_OWN_PROCESS',
      binaryPath: opts.binaryPath,
      account,
      dependencies: opts.dependencies ?? [],
      canPauseAndContinue: false,
      acceptsShutdown: false,
      processName: image,
      builtIn: false,
      imageShipped: opts.imageShipped,
    });
    this.setLogonSecret(name, opts.logonSecret ?? null);
    this.syncRegistry(name);
    this.bus?.publish({
      topic: 'windows.service.created',
      payload: {
        deviceId: this.deviceId, serviceName: name, displayName,
        binaryPath: opts.binaryPath, account, installedBy,
        startType: opts.startType ?? 'Manual', sharedProcess: SHARED_HOST_IMAGES.has(image.toLowerCase()),
      },
    });
    return '';
  }

  withdrawService(name: string): void {
    const key = name.toLowerCase();
    const svc = this.services.get(key);
    if (!svc) return;
    this.stopServiceCascade(name, true);
    this.services.delete(key);
    this.withdrawn.set(key, svc);
    this.registrySink?.removeServiceKey(svc.name);
  }

  reinstateService(name: string): void {
    const key = name.toLowerCase();
    const svc = this.withdrawn.get(key);
    if (!svc) return;
    this.withdrawn.delete(key);
    svc.state = 'Stopped';
    svc.startType = 'Manual';
    this.services.set(key, svc);
    this.syncRegistry(name);
  }

  deleteService(name: string, isAdmin: boolean): string {
    if (!isAdmin) return 'Access is denied.';
    const svc = this.services.get(name.toLowerCase());
    if (!svc) return `The specified service does not exist.`;
    if (svc.protected) return 'Access is denied.';
    if (svc.builtIn) return `Cannot delete built-in service '${svc.name}'.`;
    if (svc.markedForDelete) return WIN32_MESSAGES.get(ServiceControlError.ServiceMarkedForDelete)!;
    if (svc.state === 'Stopped') this.forget(svc);
    else svc.markedForDelete = true;
    return '';
  }

  // ─── Formatting helpers for sc command ──────────────────────────

  /** Build the flags line like (STOPPABLE, NOT_PAUSABLE, ACCEPTS_SHUTDOWN) */
  private formatStateFlags(svc: WindowsService): string {
    const isActive = svc.state === 'Running' || svc.state === 'Paused'
      || svc.state === 'StopPending';

    const stoppable = isActive ? 'STOPPABLE' : 'NOT_STOPPABLE';
    const pausable = (isActive && svc.canPauseAndContinue) ? 'PAUSABLE' : 'NOT_PAUSABLE';
    const shutdown = (isActive && svc.acceptsShutdown) ? 'ACCEPTS_SHUTDOWN' : 'IGNORES_SHUTDOWN';

    return `(${stoppable}, ${pausable}, ${shutdown})`;
  }

  /** Format the service status block shared by query, queryex, start, stop */
  formatServiceStatus(svc: WindowsService, opts?: { waitHint?: number }): string {
    const typeCode = TYPE_CODES[svc.serviceType] ?? 20;
    const stateCode = STATE_CODES[svc.state] ?? 1;
    const stateName = STATE_NAMES[svc.state] ?? svc.state.toUpperCase();
    const flags = this.formatStateFlags(svc);
    const waitHint = opts?.waitHint ?? 0;

    return [
      '',
      `SERVICE_NAME: ${svc.name}`,
      `        TYPE               : ${typeCode}  ${svc.serviceType}`,
      `        STATE              : ${stateCode}  ${stateName}`,
      `                                ${flags}`,
      `        WIN32_EXIT_CODE    : 0  (0x0)`,
      `        SERVICE_EXIT_CODE  : 0  (0x0)`,
      `        CHECKPOINT         : 0x0`,
      `        WAIT_HINT          : 0x${waitHint.toString(16)}`,
    ].join('\n');
  }

  formatScQuery(svc: WindowsService): string {
    return this.formatServiceStatus(svc);
  }

  formatScQueryEx(svc: WindowsService, pid: number): string {
    const base = this.formatServiceStatus(svc);
    return base + '\n' +
      `        PID                : ${pid}\n` +
      `        FLAGS              :`;
  }

  formatScQc(svc: WindowsService): string {
    const startTypeCode = START_TYPE_CODES[svc.startType] ?? 3;
    const startTypeName = START_TYPE_NAMES[svc.startType] ?? svc.startType;

    const lines = [
      `[SC] QueryServiceConfig SUCCESS`,
      '',
      `SERVICE_NAME: ${svc.name}`,
      `        TYPE               : ${TYPE_CODES[svc.serviceType] ?? 20}  ${svc.serviceType}`,
      `        START_TYPE         : ${startTypeCode}   ${startTypeName}`,
      `        ERROR_CONTROL      : 1   NORMAL`,
      `        BINARY_PATH_NAME   : ${svc.binaryPath}`,
      `        LOAD_ORDER_GROUP   :`,
      `        TAG                : 0`,
      `        DISPLAY_NAME       : ${svc.displayName}`,
    ];

    // Dependencies: one per line with aligned colons
    if (svc.dependencies.length === 0) {
      lines.push(`        DEPENDENCIES       :`);
    } else {
      lines.push(`        DEPENDENCIES       : ${svc.dependencies[0]}`);
      for (let i = 1; i < svc.dependencies.length; i++) {
        lines.push(`                           : ${svc.dependencies[i]}`);
      }
    }

    lines.push(`        SERVICE_START_NAME : ${svc.account || 'LocalSystem'}`);

    return lines.join('\n');
  }

  formatScEnumDependents(svc: WindowsService): string {
    const dependents = this.getAllDependents(svc.name);
    return [
      `[SC] EnumDependentServices: entriesread = ${dependents.length}`,
      ...dependents.map(dependent => this.formatServiceStatus(dependent).replace(/^(SERVICE_NAME: .*)$/m, `$1\nDISPLAY_NAME: ${dependent.displayName}`)),
    ].join('\n');
  }

  formatScDescription(svc: WindowsService): string {
    return [
      `[SC] QueryServiceConfig2 SUCCESS`,
      '',
      `SERVICE_NAME: ${svc.name}`,
      `DESCRIPTION:  ${svc.description}`,
    ].join('\n');
  }

  formatScQfailure(svc: WindowsService): string {
    const cfg = this.failureConfigs.get(svc.name.toLowerCase());
    const actionLabel = (a: RecoveryAction): string => {
      switch (a.type) {
        case 'restart': return 'RESTART';
        case 'run':     return 'RUN PROCESS';
        case 'reboot':  return 'REBOOT';
        default:        return 'NONE';
      }
    };
    const lines = [
      `[SC] QueryServiceConfig2 SUCCESS`,
      '',
      `SERVICE_NAME: ${svc.name}`,
      '',
      `        RESET_PERIOD (in seconds)    : ${cfg?.resetPeriodSec ?? 0}`,
      `        REBOOT_MESSAGE               :`,
      `        COMMAND_LINE                 : ${cfg?.command ?? ''}`,
    ];
    if (!cfg || cfg.actions.length === 0) {
      lines.push(`        FAILURE_ACTIONS              : NONE`);
    } else {
      lines.push(`        FAILURE_ACTIONS              : ${actionLabel(cfg.actions[0])} -- Delay = ${cfg.actions[0].delayMs} milliseconds.`);
      for (let i = 1; i < cfg.actions.length; i++) {
        lines.push(`                                       ${actionLabel(cfg.actions[i])} -- Delay = ${cfg.actions[i].delayMs} milliseconds.`);
      }
    }
    return lines.join('\n');
  }
}

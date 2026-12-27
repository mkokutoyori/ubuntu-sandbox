/**
 * ServiceCmdlets — Get/Start/Stop/Restart/Set/Suspend/Resume/New/Remove-Service.
 *
 * All routing goes through `ctx.providers.services` so the same cmdlet works
 * against a real WindowsPC (via `WindowsPSProviders`) or against any other
 * IServiceProvider implementation.
 *
 * Cmdlets emit ServiceInfo records (already shaped like the columns Get-Service
 * shows: Status / Name / DisplayName / ServiceType / StartType / …) so
 * downstream Sort-Object / Where-Object / Format-Table work the same way as
 * for any other PSObject pipeline.
 */

import { namedCredential } from './RemotingCmdlets';
import type { ServiceCredential } from '@/powershell/providers/PSProviders';
import { WIN32_MESSAGES } from '@/network/devices/windows/Win32Messages';
import { SERVICE_CONTROLLER } from './serviceControllerType';
import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { PSScriptBlock } from '@/powershell/parser/PSASTNode';
import type { ServiceInfo, IServiceProvider } from '@/powershell/providers/PSProviders';
import { builtinEnumValue } from '@/powershell/runtime/semantics/PSEnum';
import { declaredAs, psValueToString, registerPSDisplayFormatter } from '@/powershell/runtime/PSExpansion';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { wildcardToRegex, wildcardMatches, hasWildcard } from '@/powershell/runtime/PSWildcard';
import { ServiceControlError } from '@/network/devices/windows/WindowsServiceManager';

// ── Helpers ────────────────────────────────────────────────────────────────

/** Compile a PowerShell-style wildcard (`*`, `?`) into a case-insensitive regex. */
/**
 * Map PowerShell's user-visible `-StartupType` values onto the canonical
 * `ServiceStartType` enum the device service manager understands. Mirrors
 * the legacy executor's typeMap so cmd and PS end up with identical state.
 */
function normalizeStartupType(raw: string): string {
  const k = raw.toLowerCase();
  if (k === 'automatic')              return 'Automatic';
  if (k === 'automaticdelayedstart')  return 'AutomaticDelayedStart';
  if (k === 'manual' || k === 'demand') return 'Manual';
  if (k === 'disabled')               return 'Disabled';
  if (k === 'boot')                   return 'Boot';
  if (k === 'system')                 return 'System';
  return raw;
}

function requireServices(ctx: CmdletContext): IServiceProvider {
  if (!ctx.providers.services) {
    // PowerShellSubShell.isFallbackError catches "not recognized" and falls
    // back to the legacy executor, so this becomes invisible to end users
    // running the standalone PSInterpreter.
    throw new PSRuntimeError(commandNotFoundMessage('Get-Service'));
  }
  return ctx.providers.services;
}

/**
 * Resolve a service name from named param `-Name`, positional, or piped
 * input. Pipe input may be a string, a ServiceInfo, or a list of either.
 */
function pickServiceName(ctx: CmdletContext): string | string[] | null {
  const named = ctx.named['name'];
  if (named !== undefined && named !== null && named !== '') {
    return Array.isArray(named) ? named.map(psValueToString) : psValueToString(named);
  }
  if (ctx.positional.length > 0) {
    const p = ctx.positional[0];
    return Array.isArray(p) ? p.map(psValueToString) : psValueToString(p);
  }
  if (ctx.pipeInput !== null && ctx.pipeInput !== undefined) {
    if (Array.isArray(ctx.pipeInput)) {
      return ctx.pipeInput.map(item => extractName(item));
    }
    return extractName(ctx.pipeInput);
  }
  return null;
}

function extractName(item: PSValue): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const rec = item as Record<string, PSValue>;
    return psValueToString(rec['Name'] ?? rec['name'] ?? '');
  }
  return psValueToString(item);
}

const LOCAL_MACHINE = '.';

const CONTROLLER_SERVICE_TYPES: Readonly<Record<string, string>> = {
  WIN32_OWN_PROCESS: 'Win32OwnProcess', WIN32_SHARE_PROCESS: 'Win32ShareProcess', KERNEL_DRIVER: 'KernelDriver',
};

registerPSDisplayFormatter(SERVICE_CONTROLLER, service => psValueToString(service.ServiceName));

function toPSObject(svc: IServiceProvider, s: ServiceInfo): Record<string, PSValue> {
  const delayed = s.startType === 'AutomaticDelayedStart';
  const controllers = (names: readonly string[]): PSValue =>
    names.map(name => svc.getService(name)).filter((found): found is ServiceInfo => found !== null).map(found => toPSObject(svc, found)) as PSValue;
  const required = controllers(s.dependencies);
  const running = s.state !== 'Stopped';
  return declaredAs({
    UserName:            s.account,
    Description:         s.description,
    DelayedAutoStart:    delayed,
    BinaryPathName:      s.binaryPath,
    StartupType:         s.startType,
    Name:                s.name,
    RequiredServices:    required,
    CanPauseAndContinue: running && s.canPauseAndContinue,
    CanShutdown:         running && s.canShutdown,
    CanStop:             s.canStop,
    DisplayName:         s.displayName,
    DependentServices:   s.dependents.map(name => dependentReference(svc, name)) as PSValue,
    MachineName:         LOCAL_MACHINE,
    ServiceName:         s.name,
    ServicesDependedOn:  required,
    StartType:           builtinEnumValue('ServiceStartMode', delayed ? 'Automatic' : s.startType),
    ServiceHandle:       null,
    Status:              builtinEnumValue('ServiceControllerStatus', s.state),
    ServiceType:         CONTROLLER_SERVICE_TYPES[s.serviceType] ?? s.serviceType,
    Site:                null,
    Container:           null,
  }, SERVICE_CONTROLLER);
}

function dependentReference(svc: IServiceProvider, name: string): Record<string, PSValue> {
  const found = svc.getService(name);
  return declaredAs({
    Name: name, DisplayName: found?.displayName ?? name, ServiceName: name, Status: builtinEnumValue('ServiceControllerStatus', found?.state ?? 'Stopped'),
  }, SERVICE_CONTROLLER);
}

function asPSObjects(svc: IServiceProvider, list: ServiceInfo[]): PSValue {
  return list.map(found => toPSObject(svc, found)) as PSValue;
}

const noServiceFoundForGivenName = (name: string): string => `Cannot find any service with service name '${name}'.`;

function servicesNamed(ctx: CmdletContext, svc: IServiceProvider, name: string | string[]): ServiceInfo[] {
  const out: ServiceInfo[] = [];
  for (const n of Array.isArray(name) ? name : [name]) {
    const found = hasWildcard(n)
      ? svc.listServices().filter(s => wildcardToRegex(n).test(s.name))
      : [svc.getService(n)].filter((s): s is ServiceInfo => s !== null);
    if (found.length === 0 && !hasWildcard(n)) ctx.emitError(noServiceFoundForGivenName(n));
    out.push(...found);
  }
  return out;
}

const controllerMessages = {
  openService: (name: string) => `Cannot open '${name}' service on computer '${LOCAL_MACHINE}'.`,
  cannotStart: (name: string) => `Cannot start service '${name}' on computer '${LOCAL_MACHINE}'.`,
  stopService: (name: string) => `Cannot stop '${name}' service on computer '${LOCAL_MACHINE}'.`,
  pauseService: (name: string) => `Cannot pause '${name}' service on computer '${LOCAL_MACHINE}'.`,
  resumeService: (name: string) => `Cannot resume '${name}' service on computer '${LOCAL_MACHINE}'.`,
};

const ACCESS_DENIED = 'Access is denied.';

const serviceResources = {
  couldNotSetService: (s: ServiceInfo, error: string) => `Service '${s.displayName} (${s.name})' cannot be configured due to the following error: ${error}`,
  couldNotStopService: (s: ServiceInfo, error: string) => `Service '${s.displayName} (${s.name})' cannot be stopped due to the following error: ${error}`,
  couldNotStartService: (s: ServiceInfo, error: string) => `Service '${s.displayName} (${s.name})' cannot be started due to the following error: ${error}`,
  couldNotNewService: (name: string, displayName: string, error: string) => `Service '${displayName} (${name})' cannot be created due to the following error: ${error}`,
  couldNotRemoveService: (s: ServiceInfo, error: string) => `Service '${s.displayName} (${s.name})' cannot be removed due to the following error: ${error}`,
  couldNotSuspendService: (s: ServiceInfo, error: string) => `Service '${s.displayName} (${s.name})' cannot be suspended due to the following error: ${error}`,
  couldNotSuspendServiceNotSupported: (s: ServiceInfo) => `Service '${s.displayName} (${s.name})' cannot be suspended because the service does not support being suspended or resumed.`,
  couldNotSuspendServiceNotRunning: (s: ServiceInfo) => `Service '${s.displayName} (${s.name})' cannot be suspended because it is not currently running.`,
  couldNotResumeService: (s: ServiceInfo, error: string) => `Service '${s.displayName} (${s.name})' cannot be resumed due to the following error: ${error}`,
  couldNotResumeServiceNotSupported: (s: ServiceInfo) => `Service '${s.displayName} (${s.name})' cannot be resumed because the service does not support being suspended or resumed.`,
  couldNotResumeServiceNotRunning: (s: ServiceInfo) => `Service '${s.displayName} (${s.name})' cannot be resumed because it is not currently running.`,
  serviceHasDependentServices: (s: ServiceInfo) => `Cannot stop service '${s.displayName} (${s.name})' because it has dependent services. It can only be stopped if the Force flag is set.`,
};

function stopFailure(service: ServiceInfo, code: number): string | null {
  switch (code) {
    case ServiceControlError.None:
    case ServiceControlError.ServiceNotActive: return null;
    case ServiceControlError.DependentServicesRunning: return serviceResources.serviceHasDependentServices(service);
    case ServiceControlError.InvalidServiceControl: return serviceResources.couldNotStopService(service, controllerMessages.stopService(service.name));
    default: return serviceResources.couldNotStopService(service, controllerMessages.openService(service.name));
  }
}

interface PauseControlTexts {
  readonly notRunning: (service: ServiceInfo) => string;
  readonly notSupported: (service: ServiceInfo) => string;
  readonly failed: (service: ServiceInfo, error: string) => string;
  readonly refusedByController: (name: string) => string;
}

const SUSPEND_TEXTS: PauseControlTexts = {
  notRunning: serviceResources.couldNotSuspendServiceNotRunning, notSupported: serviceResources.couldNotSuspendServiceNotSupported,
  failed: serviceResources.couldNotSuspendService, refusedByController: controllerMessages.pauseService,
};

const RESUME_TEXTS: PauseControlTexts = {
  notRunning: serviceResources.couldNotResumeServiceNotRunning, notSupported: serviceResources.couldNotResumeServiceNotSupported,
  failed: serviceResources.couldNotResumeService, refusedByController: controllerMessages.resumeService,
};

function pauseControlFailures(service: ServiceInfo, code: number, texts: PauseControlTexts): string[] {
  if (code === ServiceControlError.None) return [];
  const cause = code === ServiceControlError.AccessDenied ? controllerMessages.openService : texts.refusedByController;
  const failed = texts.failed(service, cause(service.name));
  if (code === ServiceControlError.ServiceNotActive) return [texts.notRunning(service), failed];
  return service.canPauseAndContinue ? [failed] : [texts.notSupported(service), failed];
}

function startFailure(service: ServiceInfo, code: number): string | null {
  switch (code) {
    case ServiceControlError.None:
    case ServiceControlError.ServiceAlreadyRunning: return null;
    case ServiceControlError.FileNotFound:
    case ServiceControlError.ServiceMarkedForDelete:
    case ServiceControlError.ServiceLogonFailed:
    case ServiceControlError.ServiceDisabled: return serviceResources.couldNotStartService(service, controllerMessages.cannotStart(service.name));
    default: return serviceResources.couldNotStartService(service, controllerMessages.openService(service.name));
  }
}

function hasDependentNotStopped(svc: IServiceProvider, service: ServiceInfo): boolean {
  return service.dependents.some(name => (svc.getService(name)?.state ?? 'Stopped') !== 'Stopped');
}

// ── Get-Service / gsv ──────────────────────────────────────────────────────

export class GetServiceCmdlet implements ICmdlet {
  readonly name = 'get-service';
  readonly aliases = ['gsv'] as const;
  readonly parameters = ['Name', 'DisplayName', 'Include', 'Exclude', 'InputObject', 'DependentServices', 'RequiredServices'] as const;
  readonly closedParameterSet = true as const;
  readonly absentParameters = ['ComputerName'] as const;
  readonly parameterValues = { Name: 'serviceName' } as const;

  execute(ctx: CmdletContext): PSValue {
    const svc = requireServices(ctx);
    const displayPattern = ctx.named['displayname'];
    const name = displayPattern === undefined ? pickServiceName(ctx) : null;
    const matching = displayPattern !== undefined
      ? svc.listServices().filter(s => wildcardToRegex(psValueToString(displayPattern)).test(s.displayName))
      : name === null ? svc.listServices() : servicesNamed(ctx, svc, name);
    return asPSObjects(svc, this.related(ctx, svc, this.sift(ctx, matching)));
  }

  private related(ctx: CmdletContext, svc: IServiceProvider, services: ServiceInfo[]): ServiceInfo[] {
    const wanted = (ctx.named['dependentservices'] === true) ? 'dependents' : (ctx.named['requiredservices'] === true) ? 'dependencies' : null;
    if (wanted === null) return services;
    return services.flatMap(service => service[wanted]).map(name => svc.getService(name)).filter((s): s is ServiceInfo => s !== null);
  }

  private sift(ctx: CmdletContext, services: ServiceInfo[]): ServiceInfo[] {
    const patterns = (value: PSValue): string[] =>
      value === undefined || value === null
        ? []
        : (Array.isArray(value) ? value : [value]).map(psValueToString).filter(p => p !== '');
    const include = patterns(ctx.named['include']);
    const exclude = patterns(ctx.named['exclude']);
    let kept = services;
    if (include.length > 0) {
      kept = kept.filter(s => include.some(p => wildcardMatches(p, s.name) || wildcardMatches(p, s.displayName)));
    }
    if (exclude.length > 0) {
      kept = kept.filter(s => !exclude.some(p => wildcardMatches(p, s.name) || wildcardMatches(p, s.displayName)));
    }
    return kept;
  }
}

// ── Start / Stop / Restart / Suspend / Resume ──────────────────────────────

const INVALID_ACCOUNT = WIN32_MESSAGES.get(ServiceControlError.InvalidServiceAccount);

abstract class ServiceActionCmdlet implements ICmdlet {
  abstract readonly name: string;
  abstract readonly aliases: readonly string[];
  readonly parameters = ['Name', 'DisplayName', 'InputObject', 'Force', 'PassThru'] as const;
  protected abstract act(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo, force: boolean): void;

  execute(ctx: CmdletContext): PSValue {
    const svc = requireServices(ctx);
    const name = pickServiceName(ctx);
    if (name === null) {
      ctx.emitError(`Cannot bind ${this.name}: missing -Name`);
      return null;
    }
    const force = ctx.named['force'] === true;
    for (const service of servicesNamed(ctx, svc, name)) this.act(ctx, svc, service, force);
    return null;
  }

  protected stop(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo, force: boolean): boolean {
    if (!force && hasDependentNotStopped(svc, service)) {
      ctx.emitError(serviceResources.serviceHasDependentServices(service));
      return false;
    }
    const failure = stopFailure(service, svc.stopService(service.name, force));
    if (failure !== null) ctx.emitError(failure);
    return failure === null;
  }

  protected start(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo): void {
    const failure = startFailure(service, svc.startService(service.name));
    if (failure !== null) ctx.emitError(failure);
  }
}

export class StartServiceCmdlet extends ServiceActionCmdlet {
  readonly name = 'start-service';
  readonly supportsShouldProcess = true as const;
  readonly aliases = ['sasv'] as const;
  protected act(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo) { this.start(ctx, svc, service); }
}

export class StopServiceCmdlet extends ServiceActionCmdlet {
  readonly name = 'stop-service';
  readonly supportsShouldProcess = true as const;
  readonly aliases = ['spsv'] as const;
  protected act(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo, force: boolean) { this.stop(ctx, svc, service, force); }
}

export class RestartServiceCmdlet extends ServiceActionCmdlet {
  readonly name = 'restart-service';
  readonly supportsShouldProcess = true as const;
  readonly aliases = [] as const;
  protected act(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo, force: boolean) {
    if (this.stop(ctx, svc, service, force)) this.start(ctx, svc, service);
  }
}

export class SuspendServiceCmdlet extends ServiceActionCmdlet {
  readonly name = 'suspend-service';
  readonly aliases = [] as const;
  protected act(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo) {
    pauseControlFailures(service, svc.suspendService(service.name), SUSPEND_TEXTS).forEach(text => ctx.emitError(text));
  }
}

export class ResumeServiceCmdlet extends ServiceActionCmdlet {
  readonly name = 'resume-service';
  readonly aliases = [] as const;
  protected act(ctx: CmdletContext, svc: IServiceProvider, service: ServiceInfo) {
    pauseControlFailures(service, svc.resumeService(service.name), RESUME_TEXTS).forEach(text => ctx.emitError(text));
  }
}

// ── Set-Service ────────────────────────────────────────────────────────────

export class SetServiceCmdlet implements ICmdlet {
  readonly name = 'set-service';
  readonly displayName = 'Set-Service';
  readonly supportsShouldProcess = true as const;
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'DisplayName', 'Description', 'StartupType', 'Status', 'Credential', 'PassThru'] as const;
  readonly parameterValues = { Name: 'serviceName' } as const;

  execute(ctx: CmdletContext): PSValue {
    const svc = requireServices(ctx);
    const name = pickServiceName(ctx);
    if (name === null) {
      ctx.emitError('Cannot bind Set-Service: missing -Name');
      return null;
    }
    const opts: { credential?: ServiceCredential; startType?: string; description?: string; displayName?: string; status?: string } = {};
    // Set-Service exposes the parameter as `-StartupType`; lower-case key in
    // ctx.named is therefore `startuptype` (matches the real PowerShell name).
    // Accept the historical alias `starttype` too.
    const startupRaw = ctx.named['startuptype'] ?? ctx.named['starttype'];
    if (startupRaw !== undefined)              opts.startType   = normalizeStartupType(psValueToString(startupRaw));
    if (ctx.named['description'] !== undefined) opts.description = psValueToString(ctx.named['description']);
    if (ctx.named['displayname'] !== undefined) opts.displayName = psValueToString(ctx.named['displayname']);
    if (ctx.named['status']      !== undefined) opts.status      = psValueToString(ctx.named['status']);

    opts.credential = namedCredential(ctx, 'credential');

    const names = Array.isArray(name) ? name : [name];
    for (const n of names) {
      const msg = svc.setService(n, opts);
      const known = svc.getService(n);
      if ((msg === ACCESS_DENIED || msg === INVALID_ACCOUNT) && known !== null) ctx.emitError(`${this.displayName}: ${serviceResources.couldNotSetService(known, msg)}`);
      else if (msg) ctx.emit(msg);
    }
    return null;
  }
}

// ── New-Service / Remove-Service ───────────────────────────────────────────

export class NewServiceCmdlet implements ICmdlet {
  readonly name = 'new-service';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'BinaryPathName', 'DisplayName', 'Description', 'StartupType', 'DependsOn', 'Credential'] as const;
  readonly parameterValues = { Name: 'serviceName' } as const;

  execute(ctx: CmdletContext): PSValue {
    const svc = requireServices(ctx);
    const name        = psValueToString(ctx.named['name']        ?? ctx.positional[0] ?? '');
    const binaryPath  = psValueToString(ctx.named['binarypathname'] ?? ctx.named['binarypath'] ?? ctx.positional[1] ?? '');
    if (!name || !binaryPath) {
      ctx.emitError('New-Service requires -Name and -BinaryPathName');
      return null;
    }
    const startupRaw = ctx.named['startuptype'] ?? ctx.named['starttype'];
    const dependsOnRaw = ctx.named['dependson'];
    const msg = svc.newService(name, {
      credential: namedCredential(ctx, 'credential'),
      binaryPath,
      displayName: ctx.named['displayname'] ? psValueToString(ctx.named['displayname']) : undefined,
      startType:   startupRaw !== undefined ? normalizeStartupType(psValueToString(startupRaw)) : undefined,
      description: ctx.named['description'] ? psValueToString(ctx.named['description']) : undefined,
      dependsOn:   dependsOnRaw !== undefined
        ? (Array.isArray(dependsOnRaw) ? dependsOnRaw.map(psValueToString) : [psValueToString(dependsOnRaw)])
        : undefined,
    });
    if (msg) {
      ctx.emitError(serviceResources.couldNotNewService(name, ctx.named['displayname'] ? psValueToString(ctx.named['displayname']) : name, msg));
      return null;
    }
    const created = svc.getService(name);
    return created === null ? null : toPSObject(svc, created);
  }
}

export class RemoveServiceCmdlet implements ICmdlet {
  readonly name = 'remove-service';
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const svc = requireServices(ctx);
    const name = pickServiceName(ctx);
    if (name === null) {
      ctx.emitError('Remove-Service requires -Name');
      return null;
    }
    const names = Array.isArray(name) ? name : [name];
    for (const service of servicesNamed(ctx, svc, names)) {
      const msg = svc.removeService(service.name);
      if (msg) ctx.emitError(serviceResources.couldNotRemoveService(service, msg));
    }
    return null;
  }
}

// ── Register-WmiEvent ──────────────────────────────────────────────────────
//
// Simulates the `SELECT * FROM __InstanceModificationEvent … WHERE
// TargetInstance ISA 'Win32_Service' AND TargetInstance.Name = '<name>'`
// pattern: real WMI polls at the WITHIN interval, but since every state
// change already flows through the service manager, we deliver the -Action
// synchronously the instant it happens — indistinguishable from a WITHIN=2s
// poll catching it, and with zero risk of missing a fast transition.

const WMI_TARGET_NAME_RE = /TargetInstance\.Name\s*=\s*['"]([^'"]+)['"]/i;
const WMI_CLASS_RE = /ISA\s+['"]([^'"]+)['"]/i;

export class RegisterWmiEventCmdlet implements ICmdlet {
  readonly name = 'register-wmievent';
  readonly aliases = [] as const;
  readonly parameters = ['Query', 'Class', 'Action', 'SourceIdentifier', 'Timeout'] as const;

  execute(ctx: CmdletContext): PSValue {
    const query = psValueToString(ctx.named['query'] ?? '');
    const action = ctx.named['action'] as PSScriptBlock | undefined;
    if (!action) {
      ctx.emitError('Register-WmiEvent requires -Action in this simulator (synchronous delivery, no Wait-Event queue)');
      return null;
    }
    const classMatch = WMI_CLASS_RE.exec(query);
    const wmiClass = classMatch ? classMatch[1] : psValueToString(ctx.named['class'] ?? '');
    if (wmiClass.toLowerCase() !== 'win32_service') {
      ctx.emitError(`Register-WmiEvent: class '${wmiClass}' is not supported in this simulator (only Win32_Service instance modification)`);
      return null;
    }
    const nameMatch = WMI_TARGET_NAME_RE.exec(query);
    if (!nameMatch) {
      ctx.emitError('Register-WmiEvent: could not find "TargetInstance.Name = \'<service>\'" in -Query');
      return null;
    }
    const serviceName = nameMatch[1];
    const svc = requireServices(ctx);

    const runtime = ctx.runtime;
    const env = ctx.env;
    const subId = svc.registerInstanceWatcher(serviceName, (evt) => {
      const eventObj = {
        SourceEventArgs: {
          NewEvent: {
            TargetInstance: {
              Name: serviceName,
              State: evt.newState,
              PreviousState: evt.previousState,
            },
          },
        },
        TimeGenerated: evt.timestamp,
      } as Record<string, PSValue>;
      runtime.setVariable('Event', eventObj);
      runtime.invokeScriptBlock(action, {}, [], env, null);
    });
    return { Id: 1, SourceIdentifier: psValueToString(ctx.named['sourceidentifier'] ?? subId) } as Record<string, PSValue>;
  }
}

/**
 * Windows sc (Service Control) command — matches real sc.exe output exactly.
 *
 * Supports:
 *   - sc query [name]         — query service status
 *   - sc query type= all      — list all services
 *   - sc queryex [name]       — extended query with PID and FLAGS
 *   - sc qc <name>            — query service configuration
 *   - sc start <name>         — start a service
 *   - sc stop <name>          — stop a service
 *   - sc pause <name>         — pause a service
 *   - sc continue <name>      — resume a paused service
 *   - sc config <name> start= auto|demand|disabled
 *   - sc create <name> binPath= "..." [DisplayName= "..."] [start= ...]
 *   - sc delete <name>        — delete a service
 *   - sc description <name>   — show service description
 *   - sc qfailure <name>      — show failure recovery actions
 *   - sc sdshow <name>        — show security descriptor
 */

import { WIN32_MESSAGES } from './Win32Messages';
import { ServiceControlError } from './WindowsServiceManager';
import type { WindowsServiceManager, RecoveryAction, RecoveryActionType } from './WindowsServiceManager';
import type { WindowsProcessManager } from './WindowsProcessManager';

export interface ScContext {
  serviceManager: WindowsServiceManager;
  processManager: WindowsProcessManager;
  isAdmin: boolean;
  /** Acting username, for security-audit attribution (`obj=` account changes). */
  currentUser: string;
}

export function cmdSc(ctx: ScContext, args: string[]): string {
  if (args.length === 0) {
    return 'DESCRIPTION:\n        SC is a command line program used for communicating with the\n        Service Control Manager and services.\nUSAGE:\n        sc <server> [command] [service name] <option1> <option2>...';
  }

  const subCmd = args[0].toLowerCase();
  const subArgs = args.slice(1);

  switch (subCmd) {
    case 'query':       return scQuery(ctx, subArgs);
    case 'queryex':     return scQueryEx(ctx, subArgs);
    case 'qc':          return scQc(ctx, subArgs);
    case 'start':       return scStart(ctx, subArgs);
    case 'stop':        return scStop(ctx, subArgs);
    case 'pause':       return scPause(ctx, subArgs);
    case 'continue':    return scContinue(ctx, subArgs);
    case 'config':      return scConfig(ctx, subArgs);
    case 'create':      return scCreate(ctx, subArgs);
    case 'delete':      return scDelete(ctx, subArgs);
    case 'description': return scDescription(ctx, subArgs);
    case 'qdescription': return scDescription(ctx, subArgs.slice(0, 1));
    case 'enumdepend':  return scEnumDepend(ctx, subArgs);
    case 'qfailure':    return scQfailure(ctx, subArgs);
    case 'failure':     return scFailure(ctx, subArgs);
    case 'sdshow':      return scSdshow(ctx, subArgs);
    default:
      return `[SC] Unrecognized command "${subCmd}"`;
  }
}

function scQuery(ctx: ScContext, args: string[]): string {
  // sc query type= all — list all
  if (args.length >= 2 && args[0].toLowerCase() === 'type=' && args[1].toLowerCase() === 'all') {
    return listAllServices(ctx);
  }
  // Merge "type=" "all" patterns like "type=all"
  if (args.length >= 1 && args[0].toLowerCase().startsWith('type=')) {
    return listAllServices(ctx);
  }

  // sc query — list running services
  if (args.length === 0) {
    return listRunningServices(ctx);
  }

  // sc query <name>
  const svc = ctx.serviceManager.getService(args[0]);
  if (!svc) return `[SC] EnumQueryServicesStatus:OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;
  return ctx.serviceManager.formatScQuery(svc);
}

function listRunningServices(ctx: ScContext): string {
  const running = ctx.serviceManager.getRunningServices();
  return running.map(s => ctx.serviceManager.formatScQuery(s)).join('\n\n');
}

function listAllServices(ctx: ScContext): string {
  const all = ctx.serviceManager.getAllServices();
  return all.map(s => ctx.serviceManager.formatScQuery(s)).join('\n\n');
}

function scQc(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] QueryServiceConfig FAILED: service name required.';
  const svc = ctx.serviceManager.getService(args[0]);
  if (!svc) return `[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;
  return ctx.serviceManager.formatScQc(svc);
}

function scStart(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] StartService: service name required.';
  const name = args[0];
  const err = ctx.serviceManager.startService(name, ctx.isAdmin);
  if (err) {
    if (err.includes('FAILED 1060')) return err;
    if (err.includes('disabled')) return `[SC] StartService FAILED 1058:\n\n${err}`;
    if (err.includes('already running')) return `[SC] StartService FAILED 1056:\n\n${err}`;
    return `[SC] StartService FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  const svc = ctx.serviceManager.getService(name);

  // Real sc.exe returns full status block with START_PENDING state
  // Temporarily show START_PENDING, then state is already Running
  if (svc) {
    const saved = svc.state;
    svc.state = 'StartPending';
    const output = ctx.serviceManager.formatServiceStatus(svc, { waitHint: 0x7d0 });
    svc.state = saved;
    return output;
  }
  return ctx.serviceManager.formatServiceStatus(
    ctx.serviceManager.getService(name)!, { waitHint: 0x7d0 });
}

function scStop(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] ControlService: service name required.';
  const name = args[0];
  const svc = ctx.serviceManager.getService(name);
  const err = ctx.serviceManager.stopService(name, ctx.isAdmin);
  if (err) {
    if (err.includes('FAILED 1060')) return err;
    if (err.includes('not been started')) return `[SC] ControlService FAILED 1062:\n\n${err}`;
    if (err.includes('dependent') || err.includes('Cannot stop')) return `[SC] ControlService FAILED 1051:\n\n${err}`;
    return `[SC] ControlService FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  // Real sc.exe returns full status block with STOP_PENDING state
  if (svc) {
    const saved = svc.state;
    svc.state = 'StopPending';
    const output = ctx.serviceManager.formatServiceStatus(svc);
    svc.state = saved;
    return output;
  }
  return '';
}

function controlFailure(code: ServiceControlError): string {
  const call = code === ServiceControlError.ServiceDoesNotExist || code === ServiceControlError.AccessDenied ? 'OpenService' : 'ControlService';
  return `[SC] ${call} FAILED ${code}:\n\n${WIN32_MESSAGES.get(code) ?? ''}`;
}

function scPause(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] ControlService: service name required.';
  const name = args[0];
  const err = ctx.serviceManager.pauseService(name, ctx.isAdmin);
  if (err !== ServiceControlError.None) return controlFailure(err);
  // Show PAUSE_PENDING in output (real sc.exe shows pending state), then finalize to Paused
  const svc = ctx.serviceManager.getService(name)!;
  const saved = svc.state;
  svc.state = 'PausePending';
  const output = ctx.serviceManager.formatServiceStatus(svc);
  svc.state = saved;
  return output;
}

function scContinue(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] ControlService: service name required.';
  const name = args[0];
  const err = ctx.serviceManager.resumeService(name, ctx.isAdmin);
  if (err !== ServiceControlError.None) return controlFailure(err);
  // Show CONTINUE_PENDING in output (real sc.exe shows pending state), then finalize to Running
  const svc = ctx.serviceManager.getService(name)!;
  const saved = svc.state;
  svc.state = 'ContinuePending';
  const output = ctx.serviceManager.formatServiceStatus(svc);
  svc.state = saved;
  return output;
}

function scEnumDepend(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] EnumDependentServices: service name required.';
  const svc = ctx.serviceManager.getService(args[0]);
  if (!svc) return `[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;
  return ctx.serviceManager.formatScEnumDependents(svc);
}

function scConfig(ctx: ScContext, args: string[]): string {
  if (args.length < 2) return '[SC] ChangeServiceConfig: service name and option required.';

  const name = args[0];
  // Parse "start= auto" style arguments (sc uses space after =)
  const opts = parseScOptions(args.slice(1));

  if (opts.start) {
    const typeMap: Record<string, 'Automatic' | 'Manual' | 'Disabled'> = {
      auto: 'Automatic', demand: 'Manual', disabled: 'Disabled',
    };
    const startType = typeMap[opts.start.toLowerCase()];
    if (!startType) return `[SC] ChangeServiceConfig FAILED: Invalid start type "${opts.start}".`;
    const err = ctx.serviceManager.setStartType(name, startType, ctx.isAdmin);
    if (err) return `[SC] ChangeServiceConfig FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  if (opts.depend !== undefined) {
    const deps = opts.depend.split('/').map(s => s.trim()).filter(Boolean);
    const err = ctx.serviceManager.setDependencies(name, deps, ctx.isAdmin);
    if (err) return `[SC] ChangeServiceConfig FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  if (opts.binpath !== undefined) {
    const err = ctx.serviceManager.setBinaryPath(name, opts.binpath, ctx.isAdmin);
    if (err) return `[SC] ChangeServiceConfig FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  if (opts.displayname !== undefined) {
    const err = ctx.serviceManager.setDisplayName(name, opts.displayname, ctx.isAdmin);
    if (err) return `[SC] ChangeServiceConfig FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  if (opts.obj !== undefined) {
    const err = invalidAccount(ctx, opts.obj) || ctx.serviceManager.setAccount(name, opts.obj, ctx.isAdmin, ctx.currentUser, opts.password ?? null);
    if (err) return `[SC] ChangeServiceConfig FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  if (opts.obj === undefined && opts.password !== undefined) ctx.serviceManager.setLogonSecret(name, opts.password);

  return '[SC] ChangeServiceConfig SUCCESS';
}

function invalidAccount(ctx: ScContext, account: string | undefined): string {
  if (!ctx.isAdmin || account === undefined) return '';
  const refusal = ctx.serviceManager.accountRefusal(account);
  return refusal === ServiceControlError.None ? '' : WIN32_MESSAGES.get(refusal)!;
}

function scCreate(ctx: ScContext, args: string[]): string {
  if (args.length < 2) return '[SC] CreateService: service name and binPath= required.';

  const name = args[0];
  const opts = parseScOptions(args.slice(1));

  if (!opts.binpath) return '[SC] CreateService FAILED: binPath= is required.';

  const startTypeMap: Record<string, 'Automatic' | 'Manual' | 'Disabled'> = {
    auto: 'Automatic', demand: 'Manual', disabled: 'Disabled',
  };

  const err = invalidAccount(ctx, opts.obj) || ctx.serviceManager.createService(name, {
    logonSecret: opts.password,
    binaryPath: opts.binpath,
    displayName: opts.displayname || name,
    startType: opts.start ? startTypeMap[opts.start.toLowerCase()] : undefined,
    account: opts.obj,
    dependencies: opts.depend ? opts.depend.split('/').map(s => s.trim()).filter(Boolean) : undefined,
  }, ctx.isAdmin, ctx.currentUser);

  if (err) {
    return `[SC] CreateService FAILED${errorNumberOf(err)}:\n\n${err}`;
  }

  return '[SC] CreateService SUCCESS';
}

function scDelete(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] DeleteService: service name required.';
  const name = args[0];
  const err = ctx.serviceManager.deleteService(name, ctx.isAdmin);
  if (err) {
    if (err.includes('Cannot delete')) return `[SC] DeleteService FAILED:\n\n${err}`;
    return `[SC] DeleteService FAILED${errorNumberOf(err)}:\n\n${err}`;
  }
  return '[SC] DeleteService SUCCESS';
}

// ─── queryex — extended query with PID ───────────────────────────

function scQueryEx(ctx: ScContext, args: string[]): string {
  if (args.length >= 2 && args[0].toLowerCase() === 'type=' && args[1].toLowerCase() === 'all') {
    return ctx.serviceManager.getAllServices()
      .map(s => ctx.serviceManager.formatScQueryEx(s, findServicePid(ctx, s.name)))
      .join('\n\n');
  }
  if (args.length >= 1 && args[0].toLowerCase().startsWith('type=')) {
    return ctx.serviceManager.getAllServices()
      .map(s => ctx.serviceManager.formatScQueryEx(s, findServicePid(ctx, s.name)))
      .join('\n\n');
  }
  if (args.length === 0) {
    return ctx.serviceManager.getRunningServices()
      .map(s => ctx.serviceManager.formatScQueryEx(s, findServicePid(ctx, s.name)))
      .join('\n\n');
  }
  const svc = ctx.serviceManager.getService(args[0]);
  if (!svc) return `[SC] EnumQueryServicesStatus:OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;
  return ctx.serviceManager.formatScQueryEx(svc, findServicePid(ctx, svc.name));
}

function findServicePid(ctx: ScContext, serviceName: string): number {
  return ctx.processManager.getPidForService(serviceName);
}

// ─── description — show service description ──────────────────────

function scDescription(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] QueryServiceConfig2: service name required.';
  const svc = ctx.serviceManager.getService(args[0]);
  if (!svc) return `[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;

  // sc description <name> "new desc" — set description
  if (args.length >= 2) {
    const desc = args.slice(1).join(' ').replace(/^["']|["']$/g, '');
    const err = ctx.serviceManager.setDescription(svc.name, desc, ctx.isAdmin);
    if (err) return `[SC] ChangeServiceConfig2 FAILED:\n\n${err}`;
    return '[SC] ChangeServiceConfig2 SUCCESS';
  }

  return ctx.serviceManager.formatScDescription(svc);
}

// ─── qfailure — show failure recovery actions ────────────────────

function scQfailure(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] QueryServiceConfig2: service name required.';
  const svc = ctx.serviceManager.getService(args[0]);
  if (!svc) return `[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;
  return ctx.serviceManager.formatScQfailure(svc);
}

// ─── failure — configure recovery actions ─────────────────────────

function scFailure(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] ChangeServiceConfig2: service name required.';
  const name = args[0];
  if (!ctx.serviceManager.getService(name)) {
    return `[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;
  }
  const opts = parseScOptions(args.slice(1));
  const resetPeriodSec = opts.reset ? parseInt(opts.reset, 10) : 0;
  const err = ctx.serviceManager.setFailureConfig(name, {
    resetPeriodSec: isNaN(resetPeriodSec) ? 0 : resetPeriodSec,
    actions: opts.actions ? parseFailureActions(opts.actions) : [],
    command: opts.command || undefined,
  }, ctx.isAdmin);
  if (err) return `[SC] ChangeServiceConfig2 FAILED:\n\n${err}`;
  return '[SC] ChangeServiceConfig2 SUCCESS';
}

/** Parse `restart/10000/run/20000/reboot/30000` into ordered recovery tiers. */
function parseFailureActions(raw: string): RecoveryAction[] {
  const tokens = raw.split('/');
  const out: RecoveryAction[] = [];
  const validTypes: RecoveryActionType[] = ['restart', 'run', 'reboot', 'none'];
  for (let i = 0; i < tokens.length; i += 2) {
    const type = tokens[i].toLowerCase();
    if (!validTypes.includes(type as RecoveryActionType)) continue;
    const delayMs = parseInt(tokens[i + 1] ?? '0', 10);
    out.push({ type: type as RecoveryActionType, delayMs: isNaN(delayMs) ? 0 : delayMs });
  }
  return out;
}

// ─── sdshow — show security descriptor ───────────────────────────

function scSdshow(ctx: ScContext, args: string[]): string {
  if (args.length === 0) return '[SC] OpenService: service name required.';
  const svc = ctx.serviceManager.getService(args[0]);
  if (!svc) return `[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.`;
  // Realistic SDDL string matching Windows defaults
  return `\nD:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)`;
}

/** Parse "key= value" pairs as used by sc.exe */
function parseScOptions(args: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  const normalizeKey = (raw: string): string => raw.toLowerCase().replace(/\s/g, '');
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    // Handle "binPath=" "value" and "binpath=value"
    if (token.endsWith('=')) {
      result[normalizeKey(token.slice(0, -1))] = args[i + 1] || '';
      i++;
    } else if (token.includes('=')) {
      const separator = token.indexOf('=');
      result[normalizeKey(token.slice(0, separator))] = token.slice(separator + 1);
    }
  }
  return result;
}

const REPORTED_ERRORS = [2, 5, 1057, 1069, 1072, 1073];

function errorNumberOf(message: string): string {
  const code = REPORTED_ERRORS.find(candidate => WIN32_MESSAGES.get(candidate) === message);
  return code === undefined ? '' : ` ${code}`;
}

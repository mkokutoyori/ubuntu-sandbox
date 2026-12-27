import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { ProcessInfo, IProcessProvider } from '@/powershell/providers/PSProviders';
import { declaredAs, psValueToString } from '@/powershell/runtime/PSExpansion';
import { namedCredential } from './RemotingCmdlets';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { WIN32_MESSAGES } from '@/network/devices/windows/Win32Messages';
import type { ProviderFailure } from './ProviderFailures';
import { wildcardToRegex, hasWildcard } from '@/powershell/runtime/PSWildcard';

function requireProcesses(ctx: CmdletContext): IProcessProvider {
  if (!ctx.providers.processes) {
    throw new PSRuntimeError(commandNotFoundMessage('Get-Process'));
  }
  return ctx.providers.processes;
}

const PROCESS_TYPE = 'System.Diagnostics.Process';

function toPSObject(p: ProcessInfo): Record<string, PSValue> {
  const baseName = p.name.replace(/\.exe$/i, '');
  const cpuRounded = Math.round(p.cpuSec * 100) / 100;
  return declaredAs({
    Handles:        p.handles,
    CPU:            cpuRounded,
    WS:             Math.floor(p.wsK) * 1024,
    PM:             p.pmK * 1024,
    NPM:            p.npmK * 1024,
    VM:             p.pmK * 4 * 1024,
    WorkingSet:     Math.floor(p.wsK) * 1024,
    Id:             p.pid,
    SI:             p.sessionId,
    ProcessName:    baseName,
    StartTime:      p.startedAtMs === undefined ? null : new Date(p.startedAtMs),
    Name:           baseName,
    Status:         p.status,
    Path:           p.path ?? null,
    Owner:          p.owner,
  }, PROCESS_TYPE);
}

function asPSObjects(list: ProcessInfo[], withUserName = false): PSValue {
  return list.map(p => withUserName
    ? declaredAs({ UserName: p.owner, ...toPSObject(p) }, PROCESS_TYPE)
    : toPSObject(p)) as PSValue;
}

// ── Get-Process / gps / ps ────────────────────────────────────────────────

export class GetProcessCmdlet implements ICmdlet {
  readonly name = 'get-process';
  readonly aliases = ['gps', 'ps'] as const;
  readonly parameters = ['Name', 'Id', 'IncludeUserName', 'Module', 'FileVersionInfo'] as const;
  readonly absentParameters = ['ComputerName'] as const;
  readonly parameterValues = { Name: 'processName' } as const;

  execute(ctx: CmdletContext): PSValue {
    if (ctx.named['module'] === true || ctx.named['fileversioninfo'] === true) {
      ctx.emitError('Get-Process : -Module and -FileVersionInfo are not supported in this '
        + 'simulator: a process carries no loaded-module list.');
      return null;
    }
    const procs = requireProcesses(ctx);
    const withUser = ctx.named['includeusername'] === true;
    const id    = ctx.named['id'];
    const name  = ctx.named['name'] ?? ctx.positional[0];

    if (id !== undefined && id !== null) {
      const ids = Array.isArray(id) ? id : [id];
      const out: ProcessInfo[] = [];
      for (const v of ids) {
        const found = procs.getProcess(Number(v));
        if (found) out.push(found);
        else ctx.emitError(`Cannot find a process with the process identifier ${v}.`);
      }
      return asPSObjects(out, withUser);
    }

    if (name !== undefined && name !== null && name !== '') {
      const names = Array.isArray(name) ? name.map(psValueToString) : [psValueToString(name)];
      const out: ProcessInfo[] = [];
      for (const n of names) {
        if (hasWildcard(n)) {
          const pat = wildcardToRegex(n);
          for (const p of procs.listProcesses()) {
            const stripped = p.name.replace(/\.exe$/i, '');
            if (pat.test(p.name) || pat.test(stripped)) out.push(p);
          }
          continue;
        }
        const matches = procs.listProcesses().filter(p =>
          p.name.toLowerCase() === n.toLowerCase() ||
          p.name.toLowerCase() === n.toLowerCase() + '.exe',
        );
        if (matches.length === 0) ctx.emitError(`Cannot find a process with the name "${n}".`);
        out.push(...matches);
      }
      return asPSObjects(out, withUser);
    }

    return asPSObjects(procs.listProcesses(), withUser);
  }
}

// ── Stop-Process / kill / spps ────────────────────────────────────────────

export class StopProcessCmdlet implements ICmdlet {
  readonly name = 'stop-process';
  readonly displayName = 'Stop-Process';
  readonly supportsShouldProcess = true as const;
  readonly aliases = ['kill', 'spps'] as const;
  readonly parameters = ['Name', 'Id', 'InputObject', 'Force', 'PassThru'] as const;
  readonly parameterValues = { Name: 'processName' } as const;

  execute(ctx: CmdletContext): PSValue {
    const procs = requireProcesses(ctx);
    const force = ctx.named['force'] === true;
    const passThru = ctx.named['passthru'] === true;
    const stopped: ProcessInfo[] = [];
    const id    = ctx.named['id'];
    const name  = ctx.named['name'];
    const remember = (key: string | number): void => {
      if (!passThru) return;
      const all = procs.listProcesses();
      const found = typeof key === 'number'
        ? all.find(p => p.pid === key)
        : all.find(p => p.name.toLowerCase() === String(key).toLowerCase()
            || p.name.toLowerCase() === `${String(key).toLowerCase()}.exe`);
      if (found) stopped.push(found);
    };

    // Pipeline input: array of process objects (Get-Process | Stop-Process)
    if (ctx.pipeInput !== null && ctx.pipeInput !== undefined && id === undefined && name === undefined) {
      const items = Array.isArray(ctx.pipeInput) ? ctx.pipeInput : [ctx.pipeInput];
      for (const item of items) {
        const pid = (item as Record<string, PSValue>)?.['Id'] ?? (item as Record<string, PSValue>)?.['id'];
        if (pid !== undefined) {
          remember(Number(pid));
          const msg = procs.killProcess(Number(pid), force);
          if (msg) emitMsg(ctx, msg);
        }
      }
      return passThru ? asPSObjects(stopped) : null;
    }

    if (id !== undefined && id !== null) {
      const ids = Array.isArray(id) ? id : [id];
      for (const v of ids) {
        remember(Number(v));
        const msg = procs.killProcess(Number(v), force);
        if (msg) emitMsg(ctx, msg);
      }
      return passThru ? asPSObjects(stopped) : null;
    }
    if (name !== undefined && name !== null) {
      const names = Array.isArray(name) ? name : [name];
      for (const n of names) {
        const wanted = psValueToString(n);
        const known = procs.listProcesses().some(p =>
          p.name.toLowerCase() === wanted.toLowerCase()
          || p.name.toLowerCase() === `${wanted.toLowerCase()}.exe`);
        if (!known) {
          ctx.emitError(`Stop-Process : Cannot find a process with the name "${wanted}". `
            + `Verify the process name and call the cmdlet again.`);
          continue;
        }
        remember(wanted);
        const msg = procs.killProcess(wanted, force);
        if (msg) emitMsg(ctx, msg);
      }
      return passThru ? asPSObjects(stopped) : null;
    }

    // Positional: number → id, otherwise → name
    const arg = ctx.positional[0];
    if (arg !== undefined && arg !== null) {
      const asNum = Number(arg);
      const byId = Number.isFinite(asNum) && String(asNum) === String(arg);
      remember(byId ? asNum : psValueToString(arg));
      const msg = byId
        ? procs.killProcess(asNum, force)
        : procs.killProcess(psValueToString(arg), force);
      if (msg) emitMsg(ctx, msg);
    }
    return passThru ? asPSObjects(stopped) : null;
  }
}

/** Route ERROR-prefixed messages through emitError (so -EA SilentlyContinue
 *  suppresses them) and other messages through emit. */
function emitMsg(ctx: CmdletContext, msg: string): void {
  for (const line of msg.split(/\n(?=ERROR:|SUCCESS:)/)) emitOutcome(ctx, line);
}

function emitOutcome(ctx: CmdletContext, msg: string): void {
  const protectedProcess = /^ERROR: The process "(.+?)(?:\.exe)?" with PID (\d+) could not be terminated\.\nReason: (.+)$/i.exec(msg);
  if (protectedProcess !== null) {
    const [, name, pid, reason] = protectedProcess;
    ctx.emitError(`Stop-Process: Cannot stop process "${name} (${pid})" because of the following error: ${reason}`);
    return;
  }
  if (/^ERROR:\s*/i.test(msg)) {
    ctx.emitError(msg.replace(/^ERROR:\s*/i, ''));
    return;
  }
  const isTaskkillSuccessAnnouncement = /^SUCCESS:/i.test(msg);
  if (isTaskkillSuccessAnnouncement) return;
  ctx.emit(msg);
}

// ── Start-Process / saps ──────────────────────────────────────────────────
//
// We don't actually launch anything in the simulator; we just record that
// it was started. The legacy executor returns nothing on success and an
// error string on failure — keep the same contract.

function win32Message(code: number): string {
  return WIN32_MESSAGES.get(code) ?? '';
}

function startProcessFailure(reason: string): ProviderFailure {
  return {
    message: `This command cannot be run due to the error: ${reason}`,
    exceptionType: 'System.InvalidOperationException', errorId: 'InvalidOperationException', category: 'InvalidOperation', target: null,
  };
}

export class StartProcessCmdlet implements ICmdlet {
  readonly name = 'start-process';
  readonly aliases = ['saps'] as const;
  readonly parameters = ['FilePath', 'ArgumentList', 'WorkingDirectory', 'NoNewWindow', 'Wait', 'PassThru', 'Verb', 'WindowStyle', 'Credential'] as const;
  readonly parameterValues = { FilePath: 'path' } as const;

  execute(ctx: CmdletContext): PSValue {
    const filePath = psValueToString(
      ctx.named['filepath'] ?? ctx.named['path'] ?? ctx.positional[0] ?? '',
    );
    if (!filePath) {
      ctx.emitError('Start-Process requires -FilePath');
      return null;
    }

    // -Credential (PRD-Nslookup-Dig-Rndc-Runas.md §2.1.7/P14): the
    // PowerShell counterpart of `runas` — the process launches under the
    // named identity only once its password has actually been checked,
    // not merely accepted at face value.
    let runAsUser: string | undefined;
    const credential = namedCredential(ctx, 'credential');
    if (credential) {
      const verified = ctx.providers.processes?.checkCredential?.(credential.username, credential.password) ?? false;
      if (!verified) {
        ctx.emitFailure(startProcessFailure(win32Message(1326)));
        return null;
      }
      runAsUser = credential.username;
    }

    const verb = psValueToString(ctx.named['verb'] ?? '').toLowerCase();
    const argList = ctx.named['argumentlist'] ?? ctx.named['arguments'];
    const argString = argList === undefined ? undefined
      : Array.isArray(argList) ? argList.map(psValueToString).join(' ')
      : psValueToString(argList);
    // Derive a Windows-style image name from a bare command or a full path.
    const leaf = filePath.replace(/^["']|["']$/g, '').split(/[\\/]/).pop() ?? filePath;
    const imageName = /\.exe$/i.test(leaf) ? leaf : `${leaf}.exe`;
    const processes = ctx.providers.processes;
    const elevating = verb === 'runas' && processes?.requestElevation !== undefined;
    if (elevating) {
      const outcome = processes?.requestElevation?.(imageName);
      if (outcome !== 'granted') {
        ctx.emitFailure(startProcessFailure(win32Message(outcome === 'denied' ? 5 : 1223)));
        return null;
      }
    }
    const proc = elevating ? processes?.startElevated?.(imageName, { arguments: argString }) : processes?.startProcess?.(imageName, { arguments: argString, user: runAsUser });
    if (ctx.named['passthru'] === true) {
      return proc
        ? { Id: proc.pid, Name: proc.name, Path: filePath } as Record<string, PSValue>
        : null;
    }
    return null;
  }
}

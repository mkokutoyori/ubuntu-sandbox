import { quotedCommandOf } from '../service/InspectedProcesses';
import { physicalMemoryBytes } from '../system/PhysicalMemory';
import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import type { SshSessionTable } from '../network/SshSessionTable';
import type { UtmpSync } from '../network/UtmpSync';
import type { Signal } from '../LinuxProcessManager';
import type { ToolOutput } from '../kerberos/Krb5ToolOutput';
import { LINGER_DIRECTORY, logindSessions, type LogindAccount, type LogindSession } from './LogindModel';
import { runLoginctl, type LoginctlHost, type ScopeProcess } from './LoginctlTool';
import { CONSOLE_TERMINAL } from '../tty/TtyDevice';

export interface LoginctlSessionAction {
  terminate(sessionId: string): void;
  kill(sessionId: string, who: 'leader' | 'all', signal: Signal | null): void;
}

export interface LoginctlSources {
  readonly table: SshSessionTable;
  readonly utmp: UtmpSync | null;
  readonly action: LoginctlSessionAction | undefined;
}

const lockedSessions = new WeakMap<LinuxCommandExecutor, Set<string>>();


function accountOf(entry: { username: string; uid: number; gid: number } | undefined): LogindAccount | null {
  return entry === undefined ? null : { uid: entry.uid, gid: entry.gid, name: entry.username };
}

function scopeProcesses(executor: LinuxCommandExecutor, session: LogindSession): ScopeProcess[] {
  const processes = executor.processMgr.list();
  const members = new Set<number>([session.sshdPid, session.leader].filter((pid) => pid > 0));
  let grew = true;
  while (grew) {
    grew = false;
    for (const process of processes) {
      if (!members.has(process.pid) && members.has(process.ppid)) {
        members.add(process.pid);
        grew = true;
      }
    }
  }
  return processes
    .filter((process) => members.has(process.pid))
    .map((process) => ({ pid: process.pid, text: quotedCommandOf(process) }));
}

export function loginctlHostOf(executor: LinuxCommandExecutor, sources: LoginctlSources): LoginctlHost {
  const sessions = (): LogindSession[] => logindSessions(sources);
  const bootMs = (): number => (executor.lifecycle.bootedAt() ?? executor.simulatedDate()).getTime();
  return {
    authorize: (action, interactive) => executor.askPolkit(action, interactive),
    palette: executor.systemdPalette(),
    zone: executor.localZone(),
    sessions,
    lingering: () => new Set((executor.vfs.listDirectory(LINGER_DIRECTORY) ?? []).map((entry) => entry.name)),
    lingerSinceMs: (name) => executor.vfs.listDirectory(LINGER_DIRECTORY)?.find((entry) => entry.name === name)?.inode.mtime ?? bootMs(),
    accountByName: (name) => accountOf(executor.userMgr.getUser(name)),
    accountByUid: (uid) => accountOf(executor.userMgr.getUserByUid(uid)),
    callerUid: () => executor.userMgr.currentUid,
    callerSessionId: () => {
      const own = sessions().filter((session) => session.uid === executor.userMgr.currentUid);
      return (own.find((session) => session.tty === executor.terminalName()) ?? own.find((session) => session.tty === CONSOLE_TERMINAL) ?? own[0])?.id ?? null;
    },
    nowMs: () => executor.simulatedDate().getTime(),
    bootMs,
    physicalMemoryBytes: () => physicalMemoryBytes(executor.vfs),
    setLinger: (name, enabled) => {
      if (executor.rehearsesPolkit) return;
      executor.vfs.mkdirp('/var/lib/systemd', 0o755, 0, 0);
      executor.vfs.mkdirp(LINGER_DIRECTORY, 0o755, 0, 0);
      const path = `${LINGER_DIRECTORY}/${name}`;
      if (enabled) executor.vfs.createFileAt(path, '', 0o644, 0, 0);
      else executor.vfs.deleteFile(path);
    },
    endSession: (sessionId) => {
      if (executor.rehearsesPolkit) return;
      sources.action?.terminate(sessionId);
      lockedSessions.get(executor.machineExecutor)?.delete(sessionId);
    },
    isLocked: (sessionId) => lockedSessions.get(executor.machineExecutor)?.has(sessionId) ?? false,
    setLocked: (sessionIds, locked) => {
      if (executor.rehearsesPolkit) return;
      const held = lockedSessions.get(executor.machineExecutor) ?? new Set<string>();
      lockedSessions.set(executor.machineExecutor, held);
      for (const id of sessionIds) {
        if (locked) held.add(id);
        else held.delete(id);
      }
    },
    killSession: (sessionId, who, signal) => { if (!executor.rehearsesPolkit) sources.action?.kill(sessionId, who, signal); },
    commOf: (pid) => executor.processMgr.get(pid)?.comm ?? null,
    unitJournal: (unit, sinceMs, lines, mode) => executor.unitJournal(unit, { realtimeUsec: sinceMs * 1000 }, lines, mode),
    scopeProcesses: (session) => scopeProcesses(executor, session),
  };
}

export function runLoginctlOn(executor: LinuxCommandExecutor, sources: LoginctlSources, args: readonly string[]): ToolOutput {
  return runLoginctl(args, loginctlHostOf(executor, sources));
}

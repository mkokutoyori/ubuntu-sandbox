import type { Equipment } from '@/network';
import { ReactiveRmanSubShell } from '../subshells/rman/ReactiveRmanSubShell';
import { getOracleDatabase } from '@/terminal/commands/database';
import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import { MEDIA_RECOVERY_COMPLETE } from '@/database/oracle/commands/RecoveryRunner';
import type { HostCommandRunner } from '@/database/oracle/commands/HostCommandRunner';

export interface SyncShellHost {
  executeShellCommandSync(command: string): string;
}

export function syncShellHostOf(device: Equipment): SyncShellHost | null {
  const candidate = device as unknown as Partial<SyncShellHost>;
  return typeof candidate.executeShellCommandSync === 'function' ? (candidate as SyncShellHost) : null;
}

interface SyncShellHostAs {
  executeShellCommandSyncAs?(username: string, command: string): string;
}

export function wireSqlPlusSession(device: Equipment, session: SQLPlusSession, launchingUser?: string): void {
  session.setRecoveryRunner({
    recover(rmanStatement: string): string[] {
      const { subShell } = ReactiveRmanSubShell.create(device, ['target', '/'], { user: launchingUser });
      const untilCancel = /\s+UNTIL\s+CANCEL\s*$/i.test(rmanStatement);
      const result = subShell.processLine(`${rmanStatement.replace(/\s+UNTIL\s+CANCEL\s*$/i, '').replace(/;?\s*$/, '')};`);
      subShell.dispose();
      const text = result.output.join('\n');
      if (/media recovery complete|Finished recover/i.test(text)) {
        if (untilCancel || /\bUNTIL\b/i.test(rmanStatement)) getOracleDatabase(device.getId())?.instance.markIncompleteRecovery();
        return [MEDIA_RECOVERY_COMPLETE];
      }
      const oracleErrors = result.output.filter((line) => /^ORA-\d{5}/.test(line.trim()));
      return oracleErrors.length > 0 ? oracleErrors : ['ORA-00283: recovery session canceled due to errors', ...result.output.filter((line) => /RMAN-\d{5}/.test(line)).slice(-1)];
    },
  });
  const host = syncShellHostOf(device);
  if (host) {
    const runner: HostCommandRunner = {
      execute(command: string): string[] {
        const runAs = (device as unknown as SyncShellHostAs).executeShellCommandSyncAs;
        const workingDirectory = host.executeShellCommandSync('pwd').trim();
        const output = launchingUser !== undefined && runAs !== undefined
          ? runAs.call(device, launchingUser, command)
          : host.executeShellCommandSync(command);
        if (workingDirectory.startsWith('/')) host.executeShellCommandSync(`cd '${workingDirectory.replace(/'/g, `'\\''`)}'`);
        return output === '' ? [] : output.split('\n');
      },
    };
    session.setHostCommandRunner(runner);
  }
  const fsDevice = device as unknown as {
    writeFileFromEditor?: (path: string, content: string) => boolean;
    readFileForEditor?: (path: string) => string | null;
  };
  session.setFileIO({
    resolve: (path: string): string => {
      if (path.startsWith('/')) return path;
      const pwd = host?.executeShellCommandSync('pwd').trim();
      const baseDir = pwd && pwd.startsWith('/') ? pwd : '/root';
      return `${baseDir}/${path}`.replace(/\/{2,}/g, '/');
    },
    read: (path: string): string | null => fsDevice.readFileForEditor?.(path) ?? null,
    write: (path: string, content: string): boolean => fsDevice.writeFileFromEditor?.(path, content) ?? false,
  });
}

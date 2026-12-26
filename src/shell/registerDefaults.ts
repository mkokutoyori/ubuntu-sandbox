/**
 * registerDefaults — install the built-in shell implementations into
 * the {@link ShellFactory} registry.
 *
 * Call this from the application bootstrap (or once per test setup);
 * the call is idempotent.
 *
 * Keeping registration in its own module lets the factory and the
 * concrete shells live in their own files without circular imports:
 * the factory knows nothing about LinuxBashShell, and LinuxBashShell
 * imports the factory but not its siblings.
 */

import { isBatchRmanLine } from '@/terminal/subshells/rman/RmanInvocation';
import { readsStandardInput } from '@/terminal/commands/sqlPlusInvocation';
import { oraclePlatform } from '@/adapters/oracle/OraclePlatform';
import { installPlatformShells } from './platformShells';
import { ShellFactory } from './ShellFactory';
import { CiscoIOSShellAdapter } from './adapters/CiscoIOSShellAdapter';
import { HuaweiVRPShellAdapter } from './adapters/HuaweiVRPShellAdapter';
import { SftpShell } from './adapters/SftpShell';
import type { CliShellSession } from '@/network/devices/shells/vty/CliShellSession';
import type { SftpClientSession } from '@/network/protocols/ssh/sftp/client/SftpClientCommand';

let installed = false;

export function installDefaultShells(): void {
  if (installed) return;
  installed = true;
  installPlatformShells();
  // Interpreters reachable from a POSIX login shell. The `launcher`
  // pattern is what makes `sqlplus` open a real REPL both at the local
  // console and over the SSH wire — a future `python3`, `psql` or
  // `mysql` adapter only has to add its own line here.
  ShellFactory.register('sqlplus', (a) => new (oraclePlatform().SqlPlusShell)(a), {
    launcher: /^sqlplus\b/i, launchableFrom: ['bash'], launchesWhen: (line) => !readsStandardInput(line),
  });
  ShellFactory.register('rman', (a) => new (oraclePlatform().RmanShell)(a), {
    launcher: /^rman\b/i, launchableFrom: ['bash'], launchesWhen: (line) => !isBatchRmanLine(line),
  });
  ShellFactory.register('cisco-ios', (a) => {
    const vty = (a as { extras?: { vty?: CliShellSession | null } }).extras?.vty ?? null;
    return new CiscoIOSShellAdapter({
      device: a.device, user: a.user, context: a.context,
      parent: a.parent ?? null, vty,
    });
  });
  ShellFactory.register('huawei-vrp', (a) => {
    const vty = (a as { extras?: { vty?: CliShellSession | null } }).extras?.vty ?? null;
    return new HuaweiVRPShellAdapter({
      device: a.device, user: a.user, context: a.context,
      parent: a.parent ?? null, vty,
    });
  });
  ShellFactory.register('sftp', (a) => {
    const session = (a as { extras?: { sftpSession?: SftpClientSession } }).extras?.sftpSession;
    if (!session) throw new Error('sftp shell requires extras.sftpSession');
    return new SftpShell({
      device: a.device, user: a.user, context: a.context,
      parent: a.parent ?? null, sftpSession: session,
    });
  });
}

/** Force re-registration — for tests that need a clean slate. */
export function reinstallDefaultShells(): void {
  installed = false;
  ShellFactory.reset();
  installDefaultShells();
}

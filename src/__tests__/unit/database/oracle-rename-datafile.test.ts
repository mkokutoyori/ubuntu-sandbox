/**
 * ALTER DATABASE RENAME FILE — writes the new path in the control file
 * (v$datafile / dba_data_files). The operating system moves the file:
 * Oracle refuses a new name under which no file is found (ORA-01141).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function ls(s: { processLine: (l: string) => { output: string[] } }, p: string): string {
  return s.processLine(`HOST ls ${p}`).output.join('\n');
}

function relocate(srv: LinuxServer, s: { processLine: (l: string) => { output: string[] } }): string {
  s.processLine('SHUTDOWN IMMEDIATE');
  srv.executeShellCommandSync('mkdir -p /u02/oradata/ORCL; mv /u01/oradata/ORCL/app_data01.dbf /u02/oradata/ORCL/app_data01.dbf');
  s.processLine('STARTUP MOUNT');
  s.processLine("ALTER DATABASE RENAME FILE '/u01/oradata/ORCL/app_data01.dbf' TO '/u02/oradata/ORCL/app_data01.dbf';");
  return s.processLine('ALTER DATABASE OPEN;').output.join('\n');
}

describe('ALTER DATABASE RENAME FILE', () => {
  it('opens on the file moved by the operating system', () => {
    const srv = new LinuxServer('linux-server', 'ora-rename', 100, 100);
    const { subShell } = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
    subShell.processLine("CREATE TABLESPACE app_data DATAFILE '/u01/oradata/ORCL/app_data01.dbf' SIZE 100M;");
    expect(ls(subShell, '/u01/oradata/ORCL/')).toContain('app_data01.dbf');

    expect(relocate(srv, subShell)).toContain('Database altered.');

    // Old path is gone, new path exists.
    expect(ls(subShell, '/u01/oradata/ORCL/')).not.toContain('app_data01.dbf');
    expect(ls(subShell, '/u02/oradata/ORCL/')).toContain('app_data01.dbf');
    subShell.dispose();
  });

  it('reflects the new path in v$datafile / dba_data_files', () => {
    const srv = new LinuxServer('linux-server', 'ora-rename-cat', 100, 100);
    const { subShell } = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
    subShell.processLine("CREATE TABLESPACE app_data DATAFILE '/u01/oradata/ORCL/app_data01.dbf' SIZE 100M;");
    expect(relocate(srv, subShell)).toContain('Database altered.');
    const v = subShell.processLine('SELECT name FROM v$datafile;').output.join('\n');
    expect(v).toContain('/u02/oradata/ORCL/app_data01.dbf');
    expect(v).not.toContain('/u01/oradata/ORCL/app_data01.dbf');

    const dba = subShell.processLine('SELECT file_name FROM dba_data_files;').output.join('\n');
    expect(dba).toContain('/u02/oradata/ORCL/app_data01.dbf');
    subShell.dispose();
  });
});

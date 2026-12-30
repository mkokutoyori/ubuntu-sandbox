/**
 * What rman, sqlplus and expdp do with PATH, ORACLE_HOME and ORACLE_SID, measured on Oracle 19.3 EE (Linux container, captures p63, p73 and p74).
 * Measured: no ORACLE_SID gives ORA-12162 (sqlplus, CONNECT, rman under RMAN-04005); an unknown or wrong-case SID is an idle instance for SYSDBA, ORA-01034 for a password logon, and its
 * STARTUP looks for init<SID>.ora (ORA-01078, LRM-00109), which RMAN follows with a start without parameter file; a connect identifier ignores the SID. A missing or wrong ORACLE_HOME stops
 * the program on its message file (exit status 1); a trailing slash gives ORA-12547. Without $ORACLE_HOME/bin in the PATH the shell answers command not found (127).
 * Before, the simulator found the programs whatever the PATH and always reached ORCL. The profile /etc/profile.d/oracle.sh is what a login shell reads, cron and `env -i` do not.
 * Same change: `env` and `timeout` hand their standard input to the command they run, and `type` follows the PATH of the shell that asks.
 * Discriminated on the commit before the change: 14 of the 16 cases fall. The connect identifier passes either way (non-regression), and so does `env -i sh -c` (that shell already
 * looked commands up in its PATH). The witness on ORCL falls because `su - oracle` on a server where no Oracle program had run yet used to find no such user.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const HOME = '/u01/app/oracle/product/19c/dbhome_1';
let server: LinuxServer;
const sh = async (command: string): Promise<string> => String(await server.executeCommand(command));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'DB', 0, 0);
  await sh('su - oracle');
});

describe('ORACLE_SID', () => {
  it('witness: the login shell of oracle names ORCL and reaches it', async () => {
    expect(await sh('echo $ORACLE_SID; echo "select status from v\\$instance;" | sqlplus -s / as sysdba')).toMatch(/^ORCL\n[\s\S]*OPEN/);
  });

  it('not set: ORA-12162 for sqlplus', async () => {
    expect(await sh('env -u ORACLE_SID sqlplus -s -L / as sysdba </dev/null')).toMatch(/^ERROR:\nORA-12162: TNS:net service name is incorrectly specified\n\n\nSP2-0751/);
  });

  it('not set: ORA-12162 under RMAN-04005 for rman', async () => {
    expect(await sh('env -u ORACLE_SID rman target / </dev/null')).toContain('RMAN-04005: error from target database: \nORA-12162: TNS:net service name is incorrectly specified');
  });

  it('not set: CONNECT is refused and leaves no session', async () => {
    const out = await sh("env -u ORACLE_SID sqlplus -s /nolog <<'X'\nconnect / as sysdba\nstartup\nX");
    expect(out).toContain('ERROR:\nORA-12162: TNS:net service name is incorrectly specified\n\n\nSP2-0640: Not connected');
  });

  it('unknown: an idle instance for SYSDBA', async () => {
    expect(await sh('ORACLE_SID=NOPE sqlplus / as sysdba </dev/null')).toMatch(/Connected to an idle instance\.\n\nSQL> Disconnected/);
    expect(await sh('ORACLE_SID=orcl rman target / </dev/null')).toContain('connected to target database (not started)');
  });

  it('unknown: ORA-01034 for a password logon', async () => {
    expect(await sh('ORACLE_SID=NOPE sqlplus -s -L scott/tiger </dev/null')).toMatch(/^ERROR:\nORA-01034: ORACLE not available\nORA-27101/);
  });

  it('unknown: STARTUP looks for the parameter file of that SID, and ORCL stays open', async () => {
    expect(await sh("ORACLE_SID=NOPE sqlplus -s / as sysdba <<'X'\nstartup nomount\nX"))
      .toContain(`ORA-01078: failure in processing system parameters\nLRM-00109: could not open parameter file '${HOME}/dbs/initNOPE.ora'`);
    const started = await sh("ORACLE_SID=NOPE rman target / <<'X'\nstartup nomount;\nX");
    expect(started).toContain('starting Oracle instance without parameter file for retrieval of spfile\nOracle instance started');
    expect(await sh('ORACLE_SID=NOPE rman target / </dev/null')).toContain('connected to target database: DUMMY (not mounted)');
    expect(await sh('rman target / </dev/null')).toMatch(/connected to target database: ORCL \(DBID=\d+\)/);
  });

  it('unknown: a connect identifier still reaches the listener', async () => {
    expect(await sh('ORACLE_SID=NOPE sqlplus -L system/oracle@localhost:1521/ORCL </dev/null')).toContain('Connected to:');
  });
});

describe('ORACLE_HOME', () => {
  it('not set: sqlplus stops on its message file', async () => {
    expect(await sh(`env -u ORACLE_HOME ${HOME}/bin/sqlplus -s / as sysdba </dev/null; echo $?`))
      .toBe('Error 6 initializing SQL*Plus\nSP2-0667: Message file sp1<lang>.msb not found\nSP2-0750: You may need to set ORACLE_HOME to your Oracle software directory\n1');
  });

  it('wrong: rman and expdp stop on theirs', async () => {
    expect(await sh(`ORACLE_HOME=/nope ${HOME}/bin/rman target / </dev/null; echo $?`)).toBe('\nMessage file RMAN<lang>.msb not found\n\nVerify that ORACLE_HOME is set properly\n1');
    expect(await sh(`ORACLE_HOME=/nope ${HOME}/bin/expdp system/x`)).toContain('UDE-00019: You may need to set ORACLE_HOME to your Oracle software directory');
  });

  it('with a trailing slash: ORA-12547', async () => {
    expect(await sh(`ORACLE_HOME=${HOME}/ sqlplus -s -L / as sysdba </dev/null`)).toMatch(/^ERROR:\nORA-12547: TNS:lost contact/);
  });
});

describe('PATH', () => {
  it('without $ORACLE_HOME/bin the shell does not find the programs, nor does type', async () => {
    expect(await sh("PATH=/usr/bin:/bin bash -c 'sqlplus -v; rman target /; type sqlplus; echo $?'"))
      .toBe('bash: line 1: sqlplus: command not found\nbash: line 1: rman: command not found\nbash: line 1: type: sqlplus: not found\n1');
  });

  it('the shell of cron does not find them either', async () => {
    expect(await sh('env -i PATH=/usr/bin:/bin /bin/sh -c "rman target /"')).toBe('/bin/sh: 1: rman: not found');
  });
});

describe('standard input behind env and timeout', () => {
  it.each(['env A=1', 'timeout 5'])('%s hands it to the command', async (wrapper) => {
    expect(await sh(`${wrapper} cat <<'X'\nabc\nX`)).toBe('abc');
  });
});

describe('the terminal', () => {
  const type = async (session: LinuxTerminalSession, line: string): Promise<string[]> => {
    const before = session.lines.length;
    session.setInput(line);
    session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    return session.lines.slice(before).map((shown) => shown.text);
  };

  it('honours an assignment typed before sqlplus, and a PATH that lost the programs', async () => {
    const session = new LinuxTerminalSession('t', server);
    expect((await type(session, 'ORACLE_SID=NOPE sqlplus / as sysdba')).join('\n')).toContain('Connected to an idle instance.');
    await type(session, 'exit');
    await type(session, 'export PATH=/usr/bin:/bin');
    expect((await type(session, 'rman target /')).join('\n')).toContain('-bash: rman: command not found');
  });
});

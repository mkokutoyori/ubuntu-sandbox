/**
 * The programs of $ORACLE_HOME/bin are executable files owned by oracle:oinstall with the modes measured on Oracle Free 23.26 (`stat -c %a` in the
 * reference container): sqlplus 755; rman, lsnrctl, tnsping, expdp, impdp, sqlldr, orapwd, adrci 751; dbca, dbstart, dbshut 750. The modes decide:
 * a user outside oinstall cannot exec a 750 program, `su -c` returns its status (126). The process names and the session trace file keep the SID as
 * written (`db_pmon_FREE`, `FREE_aqpc_190.trc` on Free; `ora_pmon_ORCL`, `ORCL_ora_<pid>.trc` for the simulated 19c).
 * Measured before the fix (git stash on database.ts, CriticalFiles.ts, LinuxMachine.ts, LinuxCommandExecutor.ts, OracleConfig.ts, OracleFilesystemSync.ts,
 * SQLPlusSession.ts): 5 of the 7 cases fail — the modes and owners, `which` through the oracle PATH, the refused exec with its status, the process
 * names and the trace file name. Pass either way: the witness that `su - eve -c` runs as eve, and `sqlplus -V` through the PATH (structural: the
 * shell dispatches the built-in name without searching PATH, so the case only guards that the executable stub does not break it).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';

const BIN = ORACLE_CONFIG.BIN_DIR;

describe('the programs of ORACLE_HOME/bin are files like on Oracle Free', () => {
  let server: LinuxServer;
  beforeEach(() => {
    resetCounters();
    resetDeviceCounters();
    resetAllOracleInstances();
    Logger.reset();
    server = new LinuxServer('linux-server', 'db1', 0, 0);
    SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell.dispose();
  });

  it('carry the measured modes and belong to oracle:oinstall', async () => {
    const listing = await server.executeCommand(`stat -c '%a %U:%G %n' ${BIN}/sqlplus ${BIN}/rman ${BIN}/lsnrctl ${BIN}/tnsping ${BIN}/dbca ${BIN}/dbstart ${BIN}/dbshut`);
    expect(listing).toBe([
      `755 oracle:oinstall ${BIN}/sqlplus`,
      `751 oracle:oinstall ${BIN}/rman`,
      `751 oracle:oinstall ${BIN}/lsnrctl`,
      `751 oracle:oinstall ${BIN}/tnsping`,
      `750 oracle:oinstall ${BIN}/dbca`,
      `750 oracle:oinstall ${BIN}/dbstart`,
      `750 oracle:oinstall ${BIN}/dbshut`,
    ].join('\n'));
  });

  it('are found through the PATH of the oracle login', async () => {
    expect(await server.executeCommand(`su - oracle -c 'which sqlplus rman'`)).toBe(`${BIN}/sqlplus\n${BIN}/rman`);
  });

  it('sqlplus runs through that PATH', async () => {
    expect(await server.executeCommand(`su - oracle -c 'sqlplus -V'`)).toContain('Version 19.3.0.0.0');
  });

  it('a 750 program refuses a user outside oinstall, and su -c returns the status', async () => {
    await server.executeCommand('useradd -m eve');
    const refused = await server.executeCommand(`su - eve -c '${BIN}/dbca'; echo "status=$?"`);
    expect(refused).toMatch(new RegExp(`${BIN}/dbca: Permission denied\\nstatus=126$`));
  });

  it('witness: su - runs the command as the target user', async () => {
    await server.executeCommand('useradd -m eve');
    expect(await server.executeCommand(`su - eve -c 'id -un'`)).toBe('eve');
  });

  it('the background processes are named after the SID as written', async () => {
    const names = (await server.executeCommand('ps -eo args')).split('\n').filter(line => line.startsWith('ora_'));
    expect(names).toContain(`ora_pmon_${ORACLE_CONFIG.SID}`);
    expect(names).toContain(`ora_smon_${ORACLE_CONFIG.SID}`);
  });

  it('the session trace file is named after the SID as written', async () => {
    const answer = await server.executeCommand(`su - oracle -c "printf 'oradebug setmypid\\noradebug tracefile_name\\nexit\\n' | sqlplus -s / as sysdba"`);
    expect(answer).toMatch(new RegExp(`/${ORACLE_CONFIG.SID}_ora_\\d+\\.trc`));
  });
});

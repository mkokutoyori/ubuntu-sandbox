/*
 * Probe - `oerr`, the message lookup of $ORACLE_HOME/bin, measured on Oracle Database 19.3 (container ora19, capture cag8): the shell script and its
 * oerr.pl, the facilities of lib/facility.lis, and for every code the simulator knows the entry of the real <facility>us.msg file. The message text
 * is read from the simulator's own catalogue wherever the two agree; only the cause, the action and the differing texts are stored.
 *
 * Measured before the change: `oerr: command not found`.
 *
 * Discrimination (the sources put back to the parent commit): the 5 cases other than the WITNESS (the listing of bin) fail.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const HOME = '/u01/app/oracle/product/19c/dbhome_1';
let server: LinuxServer;
const sh = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'DB');
  await sh('which oerr; sqlplus -v');
});

describe('oerr prints the entry of the message file', () => {
  it('WITNESS: the programs of the Oracle home are installed', async () => {
    expect(await sh(`ls ${HOME}/bin/sqlplus`)).toBe(`${HOME}/bin/sqlplus`);
  });

  it('prints the entry with its cause and its action on standard output', async () => {
    expect(await sh('oerr ora 1017 2>/dev/null; echo $?')).toBe('01017, 00000, "invalid username/password; logon denied"\n// *Cause:\n// *Action:\n0');
    expect(await sh('oerr ORA 01555')).toBe([
      '01555, 00000, "snapshot too old: rollback segment number %s with name \\"%s\\" too small"',
      '// *Cause: rollback records needed by a reader for consistent read are',
      '//\t   overwritten by other writers',
      '// *Action: If in Automatic Undo Management mode, increase undo_retention',
      '//          setting. Otherwise, use larger rollback segments',
    ].join('\n'));
  });

  it('follows the facility to its component', async () => {
    expect((await sh('oerr sp2 640')).split('\n')[0]).toBe('00640, 0, "Not connected\\n"');
    expect((await sh('oerr rman 6054')).split('\n')[0]).toBe('6054, 1, "media recovery requesting unknown archived log for thread %(1)s with sequence %(2)s and starting SCN of %(3)s"');
    expect(await sh('oerr dbv 100')).toBe('100,    1, "Specified File (%s) not accessible"');
    expect(await sh('oerr ds 1')).toBe(`oerr: Cannot access the message file ${HOME}/office/mesg/dsus.msg\nNo such file or directory`);
  });

  it('refuses on standard error and exits 0', async () => {
    expect(await sh('oerr zzz 12; echo $?')).toBe("oerr: Unknown facility 'zzz' (or invalid entry)\n0");
    expect(await sh('oerr ora 12xx; echo $?')).toBe('Non-numeric characters in error message code\n0');
    expect((await sh('oerr ora-1017')).split('\n').slice(0, 3)).toEqual(['Usage: oerr facility error', '', 'Facility is identified by the prefix string in the error message.']);
    expect(await sh('oerr zzz 12 2>/dev/null; oerr ora 2>/dev/null; echo $?')).toBe('0');
  });

  it('prints nothing for a code the file does not hold', async () => {
    expect(await sh('oerr ora 99999; echo $?')).toBe('0');
  });

  it('needs ORACLE_HOME', async () => {
    expect(await sh('unset ORACLE_HOME; oerr ora 1017; echo $?')).toBe('ORACLE_HOME not set.  Please set ORACLE_HOME and try again.\n1');
    expect(await sh('ORACLE_HOME=/nope oerr ora 1017; echo $?')).toBe(`${HOME}/bin/oerr: line 29: /nope/perl/bin/perl: No such file or directory\n0`);
  });
});

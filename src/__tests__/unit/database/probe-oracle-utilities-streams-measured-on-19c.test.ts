/**
 * Which stream the Oracle utilities write to, captured on a real Oracle 19c (19.9.1) with `>out 2>err`: expdp and impdp print
 * everything on standard error (banner, logon, job, refusals, the Username prompt), except the help, on standard output, and the
 * Password prompt; sqlldr prints its banner, prompts and result on standard output and its refusals on standard error (a bad
 * command line entirely there); lsnrctl prints everything on standard output.
 * Discriminated against the code before the change: 5 of the 7 cases fall. Pass either way: the help on standard
 * output (non-regression) and the WITNESS on lsnrctl, which proves the lab separates the two streams.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
});

function lab() {
  const server = new LinuxServer('linux-server', 'db1');
  const run = (command: string): Promise<string> => server.executeCommand(command);
  const streams = async (command: string): Promise<{ out: string; err: string; status: string }> => {
    const status = (await run(`${command} > /tmp/out 2> /tmp/err; echo $?`)).trim();
    return { status, out: await run('cat /tmp/out'), err: await run('cat /tmp/err') };
  };
  return { run, streams };
}

describe('the streams of the Oracle utilities', () => {
  it('expdp prints a whole job on standard error', async () => {
    const { run, streams } = lab();
    await run("printf 'create table system.zz1 (a number);\\nexit\\n' | sqlplus -s / as sysdba");
    const { out, err, status } = await streams('expdp system/oracle tables=zz1 dumpfile=zz1.dmp');
    expect(status).toBe('0');
    expect(out).toBe('');
    expect(err).toContain('Connected to: Oracle Database 19c');
    expect(err).toMatch(/Job "SYSTEM"\."SYS_EXPORT_TABLE_01" successfully completed/);
  });

  it('expdp prints a refusal on standard error', async () => {
    const { out, err, status } = await lab().streams('expdp system/oracle foo=1');
    expect({ out, status }).toEqual({ out: '', status: '1' });
    expect(err).toContain("LRM-00101: unknown parameter name 'foo'");
  });

  it('expdp prints its help on standard output, one empty line apart', async () => {
    const { out, err, status } = await lab().streams('expdp help=y');
    expect(status).toBe('0');
    expect(out).toContain('The Data Pump export utility provides a mechanism');
    expect(err.trim()).toBe('');
  });

  it('expdp asks for the password on standard output and for the user name on standard error', async () => {
    const { run, streams } = lab();
    await run('lsnrctl status');
    const { out, err } = await streams('echo nobody | expdp');
    expect(out).toBe('Password: ');
    expect(err.split('\n').slice(6)).toEqual([
      'Username: ', 'UDE-01005: operation generated ORACLE error 1005', 'ORA-01005: null password given; logon denied', '',
      'Username: UDE-00005: unexpected End-Of-File encountered while reading input', '', '',
    ]);
  });

  it('sqlldr prints its banner on standard output and the refusal of the logon on standard error', async () => {
    const { run, streams } = lab();
    await run('lsnrctl status');
    await run("printf 'load data infile * into table t (a)\\nbegindata\\n1\\n' > /tmp/a.ctl");
    const { out, err } = await streams('cd /tmp && sqlldr system/bad control=a.ctl');
    expect(out).toContain('SQL*Loader: Release 19.0.0.0.0 - Production');
    expect(out).not.toContain('ORA-01017');
    expect(err.trimEnd().split('\n')).toEqual(['SQL*Loader-128: unable to begin a session', 'ORA-01017: invalid username/password; logon denied']);
  });

  it('sqlldr prints a bad command line entirely on standard error', async () => {
    const { out, err } = await lab().streams('sqlldr system/oracle foo=1');
    expect(out).toBe('');
    expect(err.split('\n')[0]).toBe("LRM-00101: unknown parameter name 'foo'");
    expect(err).toContain('SQL*Loader-100: Syntax error on command-line');
  });

  it('WITNESS: lsnrctl prints a failure on standard output', async () => {
    const { run, streams } = lab();
    await run('lsnrctl stop');
    const { out, err } = await streams('lsnrctl status');
    expect(err).toBe('');
    expect(out).toContain('TNS-12541');
  });
});

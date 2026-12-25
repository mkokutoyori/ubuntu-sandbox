/*
 * Probe - lsnrctl, tnsping and sqlldr without ORACLE_HOME, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `ora19`, captures
 * cag10 and cag11: the variable unset or pointing to a directory that does not exist, listener up, down and unknown).
 *
 * What 19c does. The tools run, but every sentence taken from tnsus.msg or nlus.msg becomes `Message N not found; No message file for product=network,
 * facility=TNS`. A sentence whose text ends with a line feed in the message file loses it, so the next one follows on the same line; an error keeps
 * its code and prints its arguments between brackets. sqlldr says its message 2100 twice on standard error, without a line feed, and exits 3.
 * Below, {TNS1053} stands for message 1053 of the facility TNS.
 *
 * Discriminated by restoring the parent's sources: 7 of the 8 cases fail (the tools printed their ordinary sentences). `WITNESS` passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const BANNER_LINES = 5;
const SUMMARY = '{TNS1020}{TNS1021}{TNS1022}{TNS1023}{TNS1026}{TNS1034}{TNS1024}{TNS1025}{TNS1040}{TNS1033}{TNS1028}{TNS1415}  {TNS1050}';
const REFUSED = ['{TNS1053}TNS-12541: {TNS12541}', ' TNS-12560: {TNS12560}', '  TNS-00511: {TNS511}', '   Linux Error: 111: Connection refused'];

describe('the Oracle Net tools without ORACLE_HOME, as 19.3 answers them', () => {
  let server: LinuxServer;
  const sh = (command: string): Promise<string> => server.executeCommand(command);
  const shown = async (command: string): Promise<string[]> => (await sh(`${command}; echo "[$?]"`))
    .replace(/Message (\d+) not found; No message file for product=network, facility=(TNS|NL)/g, '{$2$1}').replace(/\n$/, '').split('\n').slice(BANNER_LINES);

  beforeEach(async () => {
    resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
    server = new LinuxServer('linux-server', 'DB', 0, 0);
    await sh('tnsping ORCL; export ORACLE_HOME=');
  });

  it('WITNESS the same commands speak with ORACLE_HOME', async () => {
    await sh('export ORACLE_HOME=/u01/app/oracle/product/19c/dbhome_1');
    expect((await shown('tnsping')).at(-2)).toBe('TNS-03502: Insufficient arguments.  Usage:  tnsping <address> [<count>]');
    expect(await shown('lsnrctl foo')).toEqual(['NL-00853: undefined command "foo".  Try "help"', '[1]']);
  });

  it('lsnrctl status', async () => {
    const lines = await shown('lsnrctl status');
    expect(lines[0]).toBe(`{TNS1053}${SUMMARY}`);
    expect(lines.slice(1, 3)).toEqual(['{TNS1029}{TNS1411}', '  {TNS1408}']);
    expect(lines.at(-1)).toBe('{TNS1052}[0]');
  });

  it('lsnrctl services and version', async () => {
    const lines = await shown('lsnrctl services');
    expect(lines.slice(0, 5)).toEqual(['{TNS1053}{TNS1029}{TNS1411}', '  {TNS1408}', '    {TNS1412}', '      {TNS1037}', '         {TNS1050}']);
    expect(lines).toContain('      {TNS1417}');
    expect(await shown('lsnrctl version')).toEqual(['{TNS1053}{TNS1050}', '{TNS1052}[0]']);
  });

  it('lsnrctl stop, status and start', async () => {
    expect(await shown('lsnrctl stop')).toEqual(['{TNS1053}{TNS1052}[0]']);
    expect(await shown('lsnrctl status')).toEqual([...REFUSED, '[1]']);
    expect((await shown('lsnrctl start')).slice(0, 5)).toEqual([
      '{TNS1070}TNSLSNR for Linux: Version 19.0.0.0.0 - Production', '{NL459}', '{NL279}', '{TNS1073}', `{TNS1053}${SUMMARY}`,
    ]);
  });

  it('the refusals of lsnrctl print their arguments', async () => {
    expect(await shown('lsnrctl foo')).toEqual(['NL-00853: {NL853}\t   [] [foo] []', '[1]']);
    expect(await shown('lsnrctl services x y')).toEqual(['NL-00857: {NL857}\t   [0] [1] [services]', '[1]']);
    expect(await shown('lsnrctl status NOPE')).toEqual(['TNS-01101: {TNS1101}\t   [NOPE]', '[1]']);
    expect(await shown('lsnrctl start')).toEqual(['TNS-01106: {TNS1106}\t   [LISTENER]', '[1]']);
  });

  it('lsnrctl help and the interactive prompt', async () => {
    expect((await shown('lsnrctl help')).slice(0, 4)).toEqual(['{NL866}', '{NL861}', '', 'start           stop            status          services        ']);
    expect((await shown('echo show log_status | lsnrctl')).slice(0, 2)).toEqual(['{NL850}', 'LSNRCTL> {TNS1053}{TNS1041}{TNS1052}LSNRCTL> [0]']);
  });

  it('tnsping', async () => {
    expect(await shown('tnsping ORCL 2')).toEqual(['{TNS3511}{TNS3512}{TNS3513}{TNS3509}', '{TNS3509}', '[0]']);
    expect(await shown("tnsping '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=localhost)(PORT=1521)))'")).toEqual(['{TNS3513}{TNS3509}', '[0]']);
    expect(await shown('tnsping nope')).toEqual(['{TNS3511}TNS-03505: {TNS3505}', '[1]']);
    expect(await shown('tnsping')).toEqual(['TNS-03502: {TNS3502}', '[1]']);
  });

  it('sqlldr', async () => {
    const twice = 'Message 2100 not found; No message file for product=RDBMS, facility=UL'.repeat(2);
    expect(await sh('sqlldr 2>/tmp/err; echo "[$?]"; cat /tmp/err')).toBe(`[3]\n${twice}`);
    expect(await sh('ORACLE_HOME=/nope sqlldr nobody/x control=/nope.ctl 2>&1')).toBe(twice);
  });
});

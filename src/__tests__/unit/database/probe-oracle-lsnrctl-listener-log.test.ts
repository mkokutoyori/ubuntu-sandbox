/**
 * lsnrctl administrative commands in listener.log, measured against a real Oracle Database Free container
 * (container-registry.oracle.com/database/free, TNSLSNR 23.26.4.0.0 — the simulator announces 19c, so the VERSION number
 * is derived from the one observed encoding major<<24 | minor<<16 | patch<<12: 23.26.4 -> 387596288, hence 19.0.0.0.0 ->
 * 318767104) and the Net Services Administrator's Guide 23ai section "Analyzing Listener Logs" (entry grammar
 * `Timestamp * Connect Data [* Protocol Info] * Event [* SID | Service] * Return Code`; PROGRAM is empty for lsnrctl).
 * Measured again on a 19c 19.9 listener, whose form the simulator writes: DD-MON-YYYY HH24:MI:SS (23ai adds milliseconds and a
 * CONNECTION_ID) and an ISO timestamp line above the first entry of each second. Captured on the container: status, services, reload and stop
 * write the CONNECT_DATA form with COMMAND=, ARGUMENTS=64, SERVICE=LISTENER and VERSION=; set and show of
 * log_status, trc_level, log_file and log_directory write `* <parameter> * 0`; `set log_status off` is itself logged and
 * `set log_status on` is not (logging is off when it is processed); `set log_file|log_directory` under ADR answers
 * TNS-01251 and logs `* log_file * 1251` followed by the TNS line; `set bogus` answers NL-00853 and logs nothing; a status
 * against a stopped listener logs nothing. The start, stop and reload notices, CRS=ON and
 * the "WARNING: Subscription for node down event" line are covered by probe-oracle-lsnrctl-tnsping-measured-on-19c. Not
 * modelled: ADR disabled mode.
 * Measured before the change: no lsnrctl command wrote anything to listener.log, and `lsnrctl set|show` answered
 * LSNRCTL-00112. All 8 cases fall before the change, the witness included (no listener.log existed until a client connected);
 * the witness only proves, after the change, that the file is created by an lsnrctl command and not by a connection.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

let counter = 0;

function lab() {
  const srv = new LinuxServer('linux-server', `ls${++counter}`);
  const run = (command: string) => srv.executeCommand(command);
  const log = async () => (await run('cat /u01/app/oracle/diag/tnslsnr/*/listener/trace/listener.log 2>/dev/null')).trim();
  return { srv, run, log };
}

const STAMP = String.raw`\d{2}-[A-Z]{3}-\d{4} \d{2}:\d{2}:\d{2}`;

describe('listener.log and lsnrctl', () => {
  it('witness: the file exists once the listener ran a command', async () => {
    const l = lab();
    await l.run('lsnrctl status');
    expect(await l.run('ls /u01/app/oracle/diag/tnslsnr/*/listener/trace/')).toContain('listener.log');
  });

  it('logs status, services and reload with the CONNECT_DATA form', async () => {
    const l = lab();
    await l.run('lsnrctl status');
    await l.run('lsnrctl services');
    await l.run('lsnrctl reload');
    const text = await l.log();
    for (const command of ['status', 'services', 'reload']) {
      expect(text).toMatch(new RegExp(`^${STAMP} \\* \\(CONNECT_DATA=\\(CID=\\(PROGRAM=\\)\\(HOST=[^)]+\\)\\(USER=oracle\\)\\)\\(COMMAND=${command}\\)\\(ARGUMENTS=64\\)\\(SERVICE=LISTENER\\)\\(VERSION=318767104\\)\\) \\* ${command} \\* 0$`, 'm'));
    }
  });

  it('logs stop before the listener goes down and logs nothing for a status against a stopped listener', async () => {
    const l = lab();
    await l.run('lsnrctl stop');
    const afterStop = await l.log();
    expect(afterStop).toMatch(/\(COMMAND=stop\).* \* stop \* 0$/m);
    await l.run('lsnrctl status');
    expect(await l.log()).toBe(afterStop);
  });

  it('logs set and show of the parameters as bare entries', async () => {
    const l = lab();
    await l.run('lsnrctl set trc_level admin');
    await l.run('lsnrctl show trc_level');
    const text = await l.log();
    expect(text.match(new RegExp(`^${STAMP} \\* trc_level \\* 0$`, 'gm'))?.length).toBe(2);
    expect(await l.run('lsnrctl show trc_level')).toContain('LISTENER parameter "trc_level" set to admin');
  });

  it('logs set log_status off but not the following commands nor the set that turns it back on', async () => {
    const l = lab();
    expect(await l.run('lsnrctl set log_status off')).toContain('LISTENER parameter "log_status" set to OFF');
    await l.run('lsnrctl status');
    await l.run('lsnrctl set log_status on');
    const quiet = await l.log();
    expect(quiet.match(/\* log_status \* 0$/gm)?.length).toBe(1);
    expect(quiet).not.toMatch(/COMMAND=status/);
    await l.run('lsnrctl status');
    expect(await l.log()).toMatch(/COMMAND=status/);
  });

  it('refuses set log_file under ADR with TNS-01251, in the console and in the log', async () => {
    const l = lab();
    expect(await l.run('lsnrctl set log_file l2.log')).toContain('TNS-01251: Cannot set trace/log directory under ADR');
    expect(await l.log()).toMatch(new RegExp(`^${STAMP} \\* log_file \\* 1251\\nTNS-01251: Cannot set trace/log directory under ADR$`, 'm'));
  });

  it('answers NL-00853 to an unknown parameter and logs nothing', async () => {
    const l = lab();
    await l.run('lsnrctl status');
    const before = await l.log();
    expect(await l.run('lsnrctl set bogus on')).toContain('NL-00853: undefined set command "bogus".  Try "help set"');
    expect(await l.run('lsnrctl show bogus')).toContain('NL-00853: undefined show command "bogus".  Try "help show"');
    expect(await l.log()).toBe(before);
  });

  it('keeps timestamps in host wall time in the order the commands ran', async () => {
    const l = lab();
    await l.run('lsnrctl status');
    await l.run('lsnrctl services');
    const stamps = (await l.log()).split('\n').map((line) => /^(\d{2}-[A-Z]{3}-\d{4} \d{2}:\d{2}:\d{2})/.exec(line)?.[1]).filter(Boolean) as string[];
    expect(stamps.length).toBe(2);
    expect(stamps[0] <= stamps[1]).toBe(true);
  });
});

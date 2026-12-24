/**
 * lsnrctl and tnsping, measured on a real Oracle 19c (19.9.1, non-CDB, listener LISTENER on TCP 1521).
 * Captured there: banners (Version 19.0.0.0.0, DD-MON-YYYY HH24:MI:SS, "Copyright (c) 1991" / "(c) 1997"), exit status 1 on every
 * TNS-/NL- failure and everything on standard output, the listener name read from listener.ora (TNS-01101, TNS-01151), a second
 * listener running beside the first, completion of abbreviated verbs, set/show of every parameter, save_config, trace, the start,
 * stop and time-out entries of listener.log, naming methods of sqlnet.ora for tnsping. The copyright year is the simulator's
 * (19.3 home, 2019), the capture's is the 19.9 patch's (2020).
 * Discriminated against the code before the change: 20 of the 21 cases fall; the WITNESS (status reaches the running listener)
 * passes either way and proves the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';

const ADMIN = '/u01/app/oracle/product/19c/dbhome_1/network/admin';
const CONNECTING = 'Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=1521)))';
const COMPLETED = 'The command completed successfully';
const SECOND = `
LSNR2 =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = localhost)(PORT = 1599))
  )

SID_LIST_LSNR2 =
  (SID_LIST =
    (SID_DESC =
      (GLOBAL_DBNAME = ZZSTAT)
      (ORACLE_HOME = /u01/app/oracle/product/19c/dbhome_1)
      (SID_NAME = ORCL)
    )
  )
INBOUND_CONNECT_TIMEOUT_LSNR2 = 3
`;

let counter = 0;

function lab() {
  const server = new LinuxServer('linux-server', `lt${++counter}`);
  EquipmentRegistry.getInstance().register(server);
  const run = (command: string): Promise<string> => server.executeCommand(command);
  const body = async (command: string): Promise<string[]> => {
    const lines = (await run(`${command}; echo "rc=$?"`)).replace(/\n$/, '').split('\n');
    return lines.slice(5);
  };
  const append = async (file: string, text: string): Promise<void> => {
    await run(`cat >> ${ADMIN}/${file} <<'EOF'\n${text}\nEOF`);
  };
  return { server, run, body, append };
}

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
});

describe('lsnrctl as Oracle 19c runs it', () => {
  it('WITNESS: status reaches the running listener', async () => {
    expect(await lab().run('lsnrctl status')).toContain('STATUS of the LISTENER');
  });

  it('opens with the 19c banner', async () => {
    const lines = (await lab().run('lsnrctl show rawmode')).split('\n');
    expect(lines[0]).toBe('');
    expect(lines[1]).toMatch(/^LSNRCTL for Linux: Version 19\.0\.0\.0\.0 - Production on \d{2}-[A-Z]{3}-\d{4} \d{2}:\d{2}:\d{2}$/);
    expect(lines.slice(2, 6)).toEqual(['', 'Copyright (c) 1991, 2019, Oracle.  All rights reserved.', '', 'Raw mode is OFF']);
  });

  it('refuses a listener that listener.ora does not name', async () => {
    const { body } = lab();
    for (const verb of ['status', 'stop', 'services', 'reload']) {
      expect(await body(`lsnrctl ${verb} nosuch`)).toEqual(['TNS-01101: Could not find listener name or service name nosuch', 'rc=1']);
    }
    const start = await body('lsnrctl start nosuch');
    expect(start.slice(0, 4)).toEqual([
      'Starting /u01/app/oracle/product/19c/dbhome_1/bin/tnslsnr: please wait...', '',
      'TNSLSNR for Linux: Version 19.0.0.0.0 - Production', `System parameter file is ${ADMIN}/listener.ora`,
    ]);
    expect(start.slice(5)).toEqual([
      'TNS-01151: Missing listener name, nosuch, in LISTENER.ORA', '', 'Listener failed to start. See the error message(s) above...', '', 'rc=1',
    ]);
  });

  it('refuses an unknown verb, an unknown parameter and a wrong number of arguments with exit status 1', async () => {
    const { body } = lab();
    expect(await body('lsnrctl foo')).toEqual(['NL-00853: undefined command "foo".  Try "help"', 'rc=1']);
    expect(await body('lsnrctl set foo')).toEqual(['NL-00853: undefined set command "foo".  Try "help set"', 'rc=1']);
    expect(await body('lsnrctl status LISTENER extra')).toEqual(['NL-00857: wrong number (0 - 1 needed) of arguments to "status"', 'rc=1']);
    expect(await body('lsnrctl trace')).toEqual(['NL-00857: wrong number (1 - 2 needed) of arguments to "trace"', 'rc=1']);
  });

  it('completes an abbreviated verb and lists the candidates of an ambiguous one', async () => {
    const { body } = lab();
    expect((await body('lsnrctl stat'))[1]).toBe('STATUS of the LISTENER');
    expect(await body('lsnrctl st')).toEqual([
      'Ambiguous text "st", valid completions are:', '', 'start     stop      status    ', '', 'rc=0',
    ]);
    expect((await body('lsnrctl show log'))[2]).toBe('log_file         log_directory    log_status       ');
  });

  it('prints the help tables of 19c', async () => {
    const { body } = lab();
    expect(await body('lsnrctl help')).toEqual([
      'The following operations are available', 'An asterisk (*) denotes a modifier or extended command:', '',
      'start           stop            status          services        ',
      'servacls        version         reload          save_config     ',
      'trace           spawn           quit            exit            ',
      'set*            show*           ', '', 'rc=0',
    ]);
    expect((await body('lsnrctl show'))[3]).toBe('rawmode                              displaymode                          ');
    expect(await body('lsnrctl help services')).toEqual(['service [<listener_name>] : get the service information of the listener', '', 'rc=0']);
  });

  it('names the running listener in TNS-01106 and tries the endpoint of a stopped one', async () => {
    const { body } = lab();
    expect(await body('lsnrctl start')).toEqual(['TNS-01106: Listener using listener name LISTENER has already been started', 'rc=1']);
    expect(await body('lsnrctl stop')).toEqual([CONNECTING, COMPLETED, 'rc=0']);
    const refused = [
      CONNECTING, 'TNS-12541: TNS:no listener', ' TNS-12560: TNS:protocol adapter error', '  TNS-00511: No listener',
      '   Linux Error: 111: Connection refused', 'rc=1',
    ];
    for (const verb of ['stop', 'status', 'services', 'reload', 'version', 'show log_status']) expect(await body(`lsnrctl ${verb}`)).toEqual(refused);
  });

  it('keeps the name typed at start as the alias', async () => {
    const { run, body } = lab();
    await run('lsnrctl stop');
    const started = await body('lsnrctl start listener');
    expect(started).toContain('Listening on: (DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=0.0.0.0)(PORT=1521)))');
    expect(started).toContain('Alias                     listener');
  });

  it('runs a second listener of listener.ora beside the first, with its own services, port, process and log', async () => {
    const { run, body, append } = lab();
    await run('lsnrctl status');
    await append('listener.ora', SECOND);
    expect((await body('lsnrctl status lsnr2')).slice(0, 2)).toEqual([
      'Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=localhost)(PORT=1599)))', 'TNS-12541: TNS:no listener',
    ]);
    const started = await body('lsnrctl start lsnr2');
    expect(started).toContain('Alias                     lsnr2');
    expect(started).toContain('  (DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=127.0.0.1)(PORT=1599)))');
    expect(started).toContain('Service "ZZSTAT" has 1 instance(s).');
    expect(await run('ss -ltnp')).toMatch(/127\.0\.0\.1:1599 .*tnslsnr/);
    expect(await run('ps -ef | cat')).toMatch(/tnslsnr LSNR2 -inherit/i);
    expect(await run('ls /u01/app/oracle/diag/tnslsnr/*/lsnr2/trace')).toContain('lsnr2.log');
    expect(await body('lsnrctl stop lsnr2')).toEqual(['Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=localhost)(PORT=1599)))', COMPLETED, 'rc=0']);
    expect(await run('ss -ltn')).not.toContain(':1599');
    expect((await body('lsnrctl status'))[1]).toBe('STATUS of the LISTENER');
  });

  it('sets, shows and refuses parameter values', async () => {
    const { body } = lab();
    const shown = (name: string, value: string): string[] => [CONNECTING, `LISTENER parameter "${name}" set to ${value}`, COMPLETED, 'rc=0'];
    expect(await body('lsnrctl set trc_level 16')).toEqual(shown('trc_level', 'support'));
    expect(await body('lsnrctl set trc_level off')).toEqual(shown('trc_level', 'off'));
    expect(await body('lsnrctl set trc_level zz')).toEqual(['TNS-01107: A valid trace level was not specified', 'rc=1']);
    expect(await body('lsnrctl set log_status zz')).toEqual(['TNS-01014: set|show log_{ } [<value>]: set|show log parameters of current listener', '', 'rc=1']);
    expect(await body('lsnrctl set inbound_connect_timeout 30')).toEqual(shown('inbound_connect_timeout', '30'));
    expect(await body('lsnrctl show inbound_connect_timeout')).toEqual(shown('inbound_connect_timeout', '30'));
    expect(await body('lsnrctl show pid')).toEqual([CONNECTING, expect.stringMatching(/^PID=\(\d+\)$/), COMPLETED, 'rc=0']);
  });

  it('answers show pid with the process that ps shows', async () => {
    const { run } = lab();
    const pid = /PID=\((\d+)\)/.exec(await run('lsnrctl show pid'))?.[1];
    expect(await run('ps -ef | cat')).toMatch(new RegExp(`^\\S+\\s+${pid}\\s.*tnslsnr`, 'm'));
  });

  it('saves the changed parameters in listener.ora and reads them again at the next start', async () => {
    const { run, body } = lab();
    expect(await body('lsnrctl save_config')).toEqual([CONNECTING, 'No changes to save for LISTENER.', COMPLETED, 'rc=0']);
    await run('lsnrctl set inbound_connect_timeout 33');
    expect(await body('lsnrctl save_config')).toEqual([
      CONNECTING, 'Saved listener configuration parameters.', `Listener Parameter File   ${ADMIN}/listener.ora`,
      `Old Parameter File   ${ADMIN}/listener.bak`, COMPLETED, 'rc=0',
    ]);
    const saved = await run(`tail -4 ${ADMIN}/listener.ora`);
    expect(saved).toMatch(/^\n?#----ADDED BY TNSLSNR \d{2}-[A-Z]{3}-\d{4} \d{2}:\d{2}:\d{2}---\nINBOUND_CONNECT_TIMEOUT_LISTENER = 33\n#-{44}\n?$/);
    await run('lsnrctl stop');
    await run('lsnrctl start');
    expect((await body('lsnrctl show inbound_connect_timeout'))[1]).toBe('LISTENER parameter "inbound_connect_timeout" set to 33');
  });

  it('writes the start and the stop of the listener in listener.log', async () => {
    const { run } = lab();
    await run('lsnrctl stop');
    await run('lsnrctl start');
    const log = await run('cat /u01/app/oracle/diag/tnslsnr/*/listener/trace/listener.log');
    expect(log).toMatch(/No longer listening on: \(DESCRIPTION=\(ADDRESS=\(PROTOCOL=tcp\)\(HOST=0\.0\.0\.0\)\(PORT=1521\)\)\)\nListener completed notification to CRS on stop\n.*\(COMMAND=stop\).*\(CRS=ON\)\) \* stop \* 0/);
    expect(log).toMatch(/LISTENER for Linux: Version 19\.0\.0\.0\.0 - Production \n[\s\S]*Started with pid=\d+\nListening on: /);
  });

  it('closes a client that says nothing after inbound_connect_timeout and logs TNS-12525', async () => {
    const scheduler = new VirtualTimeScheduler();
    __setDefaultScheduler(scheduler);
    try {
      const { server, run } = lab();
      await run('lsnrctl set inbound_connect_timeout 3');
      const socket = server.getTcpStack().connect('127.0.0.1', 1521);
      let closed = false;
      socket?.onClose(() => { closed = true; });
      scheduler.advance(2_900);
      expect(closed).toBe(false);
      scheduler.advance(200);
      expect(closed).toBe(true);
      const log = await run('cat /u01/app/oracle/diag/tnslsnr/*/listener/trace/listener.log');
      expect(log).toMatch(/\* <unknown connect data> \* \(ADDRESS=\(PROTOCOL=tcp\)\(HOST=127\.0\.0\.1\)\(PORT=\d+\)\) \* establish \* <unknown sid> \* 12525\nTNS-12525: .*\n TNS-12535: .*\n {2}TNS-12606: /);
    } finally {
      __setDefaultScheduler(null);
    }
  });

  it('stops registering services once dynamic_registration is off and the instance restarted', async () => {
    const { server, run } = lab();
    await run('lsnrctl set dynamic_registration off');
    expect(await run('lsnrctl status')).toContain('status READY');
    const { instance } = getOracleDatabase(server.getId());
    instance.shutdown('IMMEDIATE');
    instance.startup();
    expect(await run('lsnrctl status')).not.toContain('status READY');
    await run('lsnrctl set dynamic_registration on');
    expect(await run('lsnrctl status')).toContain('status READY');
  });

  it('converses from a pipe behind its prompt and ends with the status of the last command', async () => {
    const { run } = lab();
    const talk = await run("printf 'show rawmode\\nset current_listener nosuch\\nstatus\\nfoo\\n' | lsnrctl");
    expect(talk.split('\n').slice(5)).toEqual([
      'Welcome to LSNRCTL, type "help" for information.', '',
      'LSNRCTL> Raw mode is OFF', 'LSNRCTL> Current Listener is nosuch',
      'LSNRCTL> TNS-01101: Could not find listener name or service name nosuch',
      'LSNRCTL> NL-00853: undefined command "foo".  Try "help"', 'LSNRCTL> ',
    ]);
    expect((await run("printf 'foo\\n' | lsnrctl > /dev/null; echo $?")).trim()).toBe('1');
    expect((await run("printf 'foo\\nexit\\n' | lsnrctl > /dev/null; echo $?")).trim()).toBe('0');
  });
});

describe('tnsping as Oracle 19c runs it', () => {
  it('resolves an alias of tnsnames.ora and repeats the ping', async () => {
    const { run, body } = lab();
    const lines = (await run('tnsping ORCL')).split('\n');
    expect(lines[1]).toMatch(/^TNS Ping Utility for Linux: Version 19\.0\.0\.0\.0 - Production on \d{2}-[A-Z]{3}-\d{4} \d{2}:\d{2}:\d{2}$/);
    expect(lines[3]).toBe('Copyright (c) 1997, 2019, Oracle.  All rights reserved.');
    expect(await body('tnsping ORCL 2')).toEqual([
      'Used parameter files:', `${ADMIN}/sqlnet.ora`, '', '', 'Used TNSNAMES adapter to resolve the alias',
      'Attempting to contact (DESCRIPTION = (ADDRESS = (PROTOCOL = TCP)(HOST = localhost)(PORT = 1521)) (CONNECT_DATA = (SERVER = DEDICATED) (SERVICE_NAME = ORCL)))',
      expect.stringMatching(/^OK \(\d+ msec\)$/), expect.stringMatching(/^OK \(\d+ msec\)$/), 'rc=0',
    ]);
  });

  it('refuses no argument and an unknown name', async () => {
    const { body } = lab();
    expect(await body('tnsping')).toEqual(['TNS-03502: Insufficient arguments.  Usage:  tnsping <address> [<count>]', 'rc=1']);
    expect(await body('tnsping nosuch')).toEqual(['Used parameter files:', `${ADMIN}/sqlnet.ora`, '', 'TNS-03505: Failed to resolve name', 'rc=1']);
  });

  it('prints the address an easy connect name resolves to', async () => {
    const { run, body } = lab();
    expect((await body('tnsping localhost:1521/x')).slice(3, 5)).toEqual([
      'Used EZCONNECT adapter to resolve the alias',
      'Attempting to contact (DESCRIPTION=(CONNECT_DATA=(SERVICE_NAME=x))(ADDRESS=(PROTOCOL=tcp)(HOST=127.0.0.1)(PORT=1521)))',
    ]);
    expect(await body('tnsping localhost:1599/x')).toContain('TNS-12541: TNS:no listener');
    await run(`rm ${ADMIN}/sqlnet.ora`);
    expect((await body('tnsping localhost'))[2]).toBe('Used HOSTNAME adapter to resolve the alias');
  });

  it('follows NAMES.DIRECTORY_PATH and TNS_ADMIN', async () => {
    const { run, body } = lab();
    await run('lsnrctl status');
    await run('mkdir /tmp/net');
    await run("echo 'NAMES.DIRECTORY_PATH= (TNSNAMES)' > /tmp/net/sqlnet.ora");
    const here = await body('TNS_ADMIN=/tmp/net tnsping localhost:1521/x');
    expect(here).toEqual(['Used parameter files:', '/tmp/net/sqlnet.ora', '', 'TNS-03505: Failed to resolve name', 'rc=1']);
  });

  it('contacts a full descriptor without naming parameter files', async () => {
    expect(await lab().body("tnsping '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=localhost)(PORT=1599)))'")).toEqual([
      'Attempting to contact (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=localhost)(PORT=1599)))', 'TNS-12541: TNS:no listener', 'rc=1',
    ]);
  });
});

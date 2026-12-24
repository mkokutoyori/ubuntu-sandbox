/**
 * Valid node checking of the listener and its remote administration, measured on Oracle 19.3 with two machines of one
 * Docker network (a listener on one, sqlplus, tnsping and lsnrctl on the other).
 * Captured there: only the word "yes" switches TCP.VALIDNODE_CHECKING on (on, true and 1 do nothing); a refused machine reads
 * ORA-12547 / TNS-12547 and listener.log keeps "Incoming connection from <address> rejected" with TNS-12546; loopback is always
 * admitted, the server's own address is not; the invited list wins over the excluded one; a list takes names, "a.b.c.*" and CIDR;
 * lsnrctl reload is enough; an unresolvable name stops the start with TNS-00584, and a reload answers TNS-00584 with status 1,
 * loses the static services and keeps both the previous list and the instance that registered itself; the instance is refused
 * like any machine when the address of the server is not invited (its service disappears, ALTER SYSTEM REGISTER is logged 12546);
 * lsnrctl from another machine reads TNS-01189, which the log of the listener keeps; ADMIN_RESTRICTIONS_<listener> = ON answers
 * TNS-12508 to every set command; VALID_NODE_CHECKING_REGISTRATION refuses an unknown word with TNS-01176.
 * lsnrctl reload puts trc_level, inbound_connect_timeout, startup_waittime and log_status back to the file or their default, and
 * keeps save_config_on_stop.
 * Discriminated against the code before the change: 10 of the 11 cases fall; the WITNESS (both machines reach the listener when
 * nothing is configured) passes either way and proves the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const ADMIN = '/u01/app/oracle/product/19c/dbhome_1/network/admin';
const SERVER = '192.168.60.10';
const APPLICATION = '192.168.60.20';
const VISITOR = '192.168.60.66';

type Host = LinuxServer | LinuxPC;

async function lab() {
  const fabric = new GenericSwitch('switch-generic', 'SW', 8);
  const attach = async (host: Host, address: string, port: number): Promise<(command: string) => Promise<string>> => {
    new Cable(`c${port}`).connect(host.getPort('eth0')!, fabric.getPort(`eth${port}`)!);
    await host.executeCommand(`sudo ip addr add ${address}/24 dev eth0`);
    await host.executeCommand('sudo ip link set eth0 up');
    return (command) => host.executeCommand(command);
  };
  const server = await attach(new LinuxServer('linux-server', 'srv-ora'), SERVER, 1);
  const application = await attach(new LinuxServer('linux-server', 'srv-appli'), APPLICATION, 2);
  const visitor = await attach(new LinuxPC('linux-pc', 'pc-visiteur'), VISITOR, 3);
  await server(`echo "${APPLICATION} srv-appli" | sudo tee -a /etc/hosts`);
  await server(`sudo sed -i 's/^127.0.1.1.*/${SERVER} srv-ora/' /etc/hosts`);
  await server('lsnrctl status');
  const logon = async (from: (command: string) => Promise<string>, address = SERVER): Promise<string> =>
    /ORA-\d+[^\n]*/.exec(await from(`sqlplus -L -s nobody/x@${address}/ORCL </dev/null`))?.[0] ?? '';
  const configure = async (...lines: string[]): Promise<string> => {
    await server(`echo 'NAMES.DIRECTORY_PATH = (TNSNAMES, EZCONNECT)' > ${ADMIN}/sqlnet.ora`);
    for (const line of lines) await server(`echo '${line}' >> ${ADMIN}/sqlnet.ora`);
    return server('lsnrctl reload');
  };
  const log = (): Promise<string> => server('cat /u01/app/oracle/diag/tnslsnr/srv-ora/listener/trace/listener.log');
  return { server, application, visitor, logon, configure, log };
}

const ADMITTED = 'ORA-01017: invalid username/password; logon denied';
const REFUSED = 'ORA-12547: TNS:lost contact';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
});

describe('TCP.VALIDNODE_CHECKING', () => {
  it('WITNESS: without the parameter every machine reaches the listener', async () => {
    const { application, visitor, logon } = await lab();
    expect([await logon(application), await logon(visitor)]).toEqual([ADMITTED, ADMITTED]);
  });

  it('admits the invited machines, refuses the others and keeps their address in listener.log', async () => {
    const { application, visitor, logon, configure, log } = await lab();
    await configure('TCP.VALIDNODE_CHECKING = YES', `TCP.INVITED_NODES = (${SERVER}, srv-appli)`);
    expect([await logon(application), await logon(visitor)]).toEqual([ADMITTED, REFUSED]);
    expect((await visitor(`tnsping ${SERVER}/ORCL`)).trimEnd().split('\n').at(-1)).toBe('TNS-12547: TNS:lost contact');
    const written = await log();
    expect(written).toMatch(new RegExp(`Incoming connection from ${VISITOR} rejected \\n\\S+ \\S+ \\* 12546\\nTNS-12546: TNS:permission denied\\n TNS-12560: TNS:protocol adapter error\\n  TNS-00516: Permission denied\\n`));
    expect(written.match(/rejected/g)).toHaveLength(2);
  });

  it('always admits loopback, not the address of the server itself', async () => {
    const { server, logon, configure } = await lab();
    await configure('TCP.VALIDNODE_CHECKING = YES', `TCP.INVITED_NODES = (${APPLICATION})`);
    expect([await logon(server, 'localhost'), await logon(server, SERVER)]).toEqual([ADMITTED, REFUSED]);
  });

  it('reads names, a trailing wildcard and CIDR; the invited list wins over the excluded one', async () => {
    const { application, visitor, logon, configure } = await lab();
    for (const [lines, expected] of [
      [['TCP.EXCLUDED_NODES = (192.168.60.64/28)'], [ADMITTED, REFUSED]],
      [['TCP.INVITED_NODES = (192.168.60.*)'], [ADMITTED, ADMITTED]],
      [['TCP.EXCLUDED_NODES = (192.168.60.66)', 'TCP.INVITED_NODES = (192.168.60.0/24)'], [ADMITTED, ADMITTED]],
      [['TCP.INVITED_NODES = ()'], [REFUSED, REFUSED]],
    ] as const) {
      await configure('TCP.VALIDNODE_CHECKING = YES', ...lines);
      expect([await logon(application), await logon(visitor)]).toEqual(expected);
    }
  });

  it('is switched on by the word yes alone', async () => {
    const { visitor, logon, configure } = await lab();
    const answers: string[] = [];
    for (const word of ['on', 'true', '1', 'no', 'yes']) {
      await configure(`TCP.VALIDNODE_CHECKING = ${word}`, `TCP.INVITED_NODES = (${APPLICATION})`);
      answers.push(await logon(visitor));
    }
    expect(answers).toEqual([ADMITTED, ADMITTED, ADMITTED, ADMITTED, REFUSED]);
  });

  it('a name nobody resolves keeps the previous list at a reload and prevents the start', async () => {
    const { server, application, visitor, logon, configure, log } = await lab();
    await configure('TCP.VALIDNODE_CHECKING = YES', `TCP.INVITED_NODES = (${SERVER}, ${APPLICATION})`);
    expect(await server('lsnrctl status')).toMatch(/status UNKNOWN[^]*status READY/);
    const reloaded = await configure('TCP.VALIDNODE_CHECKING = YES', `TCP.INVITED_NODES = (${SERVER}, ${APPLICATION}, nulle-part)`);
    expect(reloaded.trimEnd().split('\n').slice(-2)).toEqual(['TNS-00584: Valid node checking configuration error', ' TNS-12560: TNS:protocol adapter error']);
    expect(await log(), 'log of the reload').toMatch(/\nError while resolving host nulle-part\n[^\n]* \* reload \* 12560\nTNS-12560: TNS:protocol adapter error\n TNS-00584: Valid node checking configuration error\n/);
    const status = await server('lsnrctl status');
    expect([/UNKNOWN/.test(status), /status READY/.test(status)]).toEqual([false, true]);
    expect([await logon(application), await logon(visitor)]).toEqual([ADMITTED, REFUSED]);
    await server('lsnrctl stop');
    const started = await server('lsnrctl start');
    expect(started).toContain('Error listening on: (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=1521)))\nTNS-12560: TNS:protocol adapter error\n TNS-00584: Valid node checking configuration error\n');
    expect(started).toContain('Listener failed to start. See the error message(s) above...');
    expect(await logon(application)).toBe('ORA-12541: TNS:no listener');
  });

  it('refuses the registration of the instance when the server is not on its own list', async () => {
    const { server, configure, log } = await lab();
    await configure('TCP.VALIDNODE_CHECKING = YES', `TCP.INVITED_NODES = (${APPLICATION})`);
    expect(await server('lsnrctl status')).not.toContain('status READY');
    const before = (await log()).match(/rejected/g)?.length ?? 0;
    await server("echo 'ALTER SYSTEM REGISTER;' | sqlplus -s / as sysdba");
    expect((await log()).match(/rejected/g)).toHaveLength(before + 1);
    await configure('TCP.VALIDNODE_CHECKING = YES', `TCP.INVITED_NODES = (${SERVER}, ${APPLICATION})`);
    expect(await server('lsnrctl status')).toContain('status READY');
  });
});

describe('administration of the listener', () => {
  it('refuses lsnrctl from another machine and writes it down', async () => {
    const { application, log } = await lab();
    for (const verb of ['status', 'stop']) expect(await application(`lsnrctl ${verb} ${SERVER}`)).toContain('\nTNS-01189: The listener could not authenticate the user');
    expect(await log()).toMatch(/\(HOST=srv-appli\)\(USER=oracle\)\)\(COMMAND=stop\)\(ARGUMENTS=64\)\(SERVICE=192\.168\.60\.10\)\(VERSION=318767104\)\(CRS=ON\)\) \* stop \* 1189\nTNS-01189: The listener could not authenticate the user/);
  });

  it('ADMIN_RESTRICTIONS answers TNS-12508 to set, not to show', async () => {
    const { server, log } = await lab();
    await server(`echo 'ADMIN_RESTRICTIONS_LISTENER = ON' >> ${ADMIN}/listener.ora`);
    await server('lsnrctl reload');
    expect(await server('lsnrctl set log_status off')).toContain('TNS-12508: TNS:listener could not resolve the COMMAND given');
    expect(await server('lsnrctl show log_status')).toContain('LISTENER parameter "log_status" set to ON');
    expect(await log()).toContain(' * log_status * 12508\nTNS-12508: TNS:listener could not resolve the COMMAND given');
  });

  it('a reload forgets what set changed, except save_config_on_stop', async () => {
    const { server } = await lab();
    for (const change of ['trc_level user', 'inbound_connect_timeout 33', 'log_status off', 'save_config_on_stop on']) await server(`lsnrctl set ${change}`);
    await server('lsnrctl reload');
    for (const [setting, value] of [['trc_level', 'off'], ['inbound_connect_timeout', '60'], ['log_status', 'ON'], ['save_config_on_stop', 'ON']]) {
      expect(await server(`lsnrctl show ${setting}`)).toContain(`LISTENER parameter "${setting}" set to ${value}`);
    }
  });

  it('VALID_NODE_CHECKING_REGISTRATION takes the documented words only', async () => {
    const { server } = await lab();
    expect(await server('lsnrctl set valid_node_checking_registration zorglub')).toContain('TNS-01176: Error in loading the new parameter value');
    expect(await server('lsnrctl set valid_node_checking_registration subnet')).toContain('LISTENER parameter "valid_node_checking_registration" set to subnet');
  });
});

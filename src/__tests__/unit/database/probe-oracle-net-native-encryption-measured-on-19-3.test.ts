/**
 * Native network encryption and checksumming of Oracle Net, measured on Oracle 19.3: a listener on one TCP port, sqlplus with its
 * own sqlnet.ora, V$SESSION_CONNECT_INFO read in the session.
 * Captured there: a side that asks (REQUESTED, REQUIRED) against the default ACCEPTED switches the service on, two ACCEPTED leave
 * it off; REJECTED against REQUIRED is ORA-12660, no common algorithm with REQUIRED is ORA-12650 and with REQUESTED stays in clear;
 * the algorithm is the first of the server's list that the client also knows, AES256 and SHA1 by default; a word the server does
 * not know closes the connection (ORA-12537), on the client it is ORA-12699 (level) or ORA-12649 (algorithm).
 * The wire shows the statements and the rows in clear without encryption, but never the password of the logon.
 * The key exchange of the logon and of the services is a Diffie-Hellman of ours, not the byte layout of a real client.
 * Discriminated against the code before the change: 6 of the 7 cases fall; the WITNESS (the statement and the row are readable on
 * the wire when nothing is configured) passes either way and proves the capture.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const SQLNET = '/u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora';
const SERVER = '192.168.60.10';
const CLIENT = '192.168.60.20';
const CARD = '4970-1012-3456-7890';

async function lab() {
  const fabric = new GenericSwitch('switch-generic', 'SW', 8);
  const attach = async (name: string, address: string, port: number) => {
    const host = new LinuxServer('linux-server', name);
    new Cable(`c${port}`).connect(host.getPort('eth0')!, fabric.getPort(`eth${port}`)!);
    await host.executeCommand(`sudo ip addr add ${address}/24 dev eth0`);
    await host.executeCommand('sudo ip link set eth0 up');
    return (command: string): Promise<string> => host.executeCommand(command);
  };
  const server = await attach('srv-ora', SERVER, 1);
  const client = await attach('srv-appli', CLIENT, 2);
  await server(`printf 'CREATE USER appli IDENTIFIED BY "Mot-De-Passe-26";\\nGRANT CREATE SESSION, SELECT ANY DICTIONARY TO appli;\\n' | sqlplus -s / as sysdba`);
  await client(`mkdir -p ${SQLNET.slice(0, SQLNET.lastIndexOf('/'))}`);
  const configure = async (serverLines: readonly string[], clientLines: readonly string[]): Promise<void> => {
    for (const [on, lines] of [[server, serverLines], [client, clientLines]] as const) {
      await on(`printf '%s\\n' 'NAMES.DIRECTORY_PATH = (TNSNAMES, EZCONNECT)' ${lines.map((line) => `'${line}'`).join(' ')} > ${SQLNET}`);
    }
  };
  const ask = (statement: string): Promise<string> =>
    client(`printf 'SET PAGESIZE 0 FEEDBACK OFF LINESIZE 120\\n${statement}\\n' | sqlplus -L -s appli/Mot-De-Passe-26@${SERVER}/ORCL`);
  const banners = async (): Promise<string[]> => {
    const answer = await ask("SELECT network_service_banner FROM v\\$session_connect_info WHERE sid = SYS_CONTEXT(\\'USERENV\\', \\'SID\\');".replace(/\\'/g, "'\\''").replace('\\$', '$'));
    const refusal = /ORA-\d+[^\n]*/.exec(answer)?.[0];
    return refusal === undefined ? [...answer.matchAll(/^(\S+) (?:Encryption|Crypto-checksumming) service adapter/gm)].map((match) => match[1]) : [refusal];
  };
  return { server, client, configure, ask, banners };
}

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
});

describe('native services of Oracle Net', () => {
  it('WITNESS: without encryption the statement and the row are readable on the wire', async () => {
    const { server, ask } = await lab();
    await server('tcpdump -i eth0 -w /tmp/clear.pcap tcp port 1521 &');
    expect(await ask(`SELECT '\\''${CARD}'\\'' FROM dual;`)).toContain(CARD);
    await server('kill %1');
    expect(await server('strings /tmp/clear.pcap')).toContain(CARD);
  });

  it('never carries the password of the logon in clear', async () => {
    const { server, ask } = await lab();
    await server('tcpdump -i eth0 -w /tmp/logon.pcap tcp port 1521 &');
    await ask('SELECT 1 FROM dual;');
    await server('kill %1');
    const wire = await server('strings /tmp/logon.pcap');
    expect(wire).toMatch(/appli/i);
    expect(wire).not.toContain('Mot-De-Passe-26');
  });

  it('hides the statement and the row once the server requires it', async () => {
    const { server, configure, ask } = await lab();
    await configure(['SQLNET.ENCRYPTION_SERVER = REQUIRED'], []);
    await server('tcpdump -i eth0 -w /tmp/sealed.pcap tcp port 1521 &');
    expect(await ask(`SELECT '\\''${CARD}'\\'' FROM dual;`)).toContain(CARD);
    await server('kill %1');
    const wire = await server('strings /tmp/sealed.pcap');
    expect(wire).toContain('SERVICE_NAME=ORCL');
    expect(wire).not.toContain(CARD);
    expect(wire).not.toMatch(/SELECT/);
  });

  it('switches on when one side asks, and only then', async () => {
    const { configure, banners } = await lab();
    const outcomes: Record<string, string[]> = {};
    for (const [server, client] of [['ACCEPTED', 'ACCEPTED'], ['REQUIRED', 'ACCEPTED'], ['REQUESTED', 'ACCEPTED'], ['ACCEPTED', 'REQUESTED'], ['REQUESTED', 'REJECTED'], ['REQUIRED', 'REJECTED'], ['REJECTED', 'REQUIRED']]) {
      await configure([`SQLNET.ENCRYPTION_SERVER = ${server}`], [`SQLNET.ENCRYPTION_CLIENT = ${client}`]);
      outcomes[`${server}/${client}`] = await banners();
    }
    const incompatible = 'ORA-12660: Encryption or crypto-checksumming parameters incompatible';
    expect(outcomes).toEqual({
      'ACCEPTED/ACCEPTED': [], 'REQUIRED/ACCEPTED': ['AES256'], 'REQUESTED/ACCEPTED': ['AES256'], 'ACCEPTED/REQUESTED': ['AES256'],
      'REQUESTED/REJECTED': [], 'REQUIRED/REJECTED': [incompatible], 'REJECTED/REQUIRED': [incompatible],
    });
  });

  it('takes the first algorithm of the server that the client knows', async () => {
    const { configure, banners } = await lab();
    await configure(['SQLNET.ENCRYPTION_SERVER = REQUIRED', 'SQLNET.ENCRYPTION_TYPES_SERVER = (AES192, AES128)'], ['SQLNET.ENCRYPTION_TYPES_CLIENT = (AES128, AES192)']);
    expect(await banners()).toEqual(['AES192']);
    await configure(['SQLNET.ENCRYPTION_SERVER = REQUIRED', 'SQLNET.ENCRYPTION_TYPES_SERVER = (AES256)'], ['SQLNET.ENCRYPTION_TYPES_CLIENT = (AES128)']);
    expect(await banners()).toEqual(['ORA-12650: No common encryption or data integrity algorithm']);
    await configure(['SQLNET.ENCRYPTION_SERVER = REQUESTED', 'SQLNET.ENCRYPTION_TYPES_SERVER = (AES256)'], ['SQLNET.ENCRYPTION_TYPES_CLIENT = (AES128)']);
    expect(await banners()).toEqual([]);
  });

  it('adds a checksum on its own or with the encryption', async () => {
    const { configure, banners } = await lab();
    await configure(['SQLNET.CRYPTO_CHECKSUM_SERVER = REQUIRED'], []);
    expect(await banners()).toEqual(['SHA1']);
    await configure(['SQLNET.ENCRYPTION_SERVER = REQUIRED', 'SQLNET.CRYPTO_CHECKSUM_SERVER = REQUIRED', 'SQLNET.CRYPTO_CHECKSUM_TYPES_SERVER = (SHA256)'], []);
    expect(await banners()).toEqual(['AES256', 'SHA256']);
  });

  it('answers a word nobody knows differently on each side', async () => {
    const { configure, banners } = await lab();
    await configure(['SQLNET.ENCRYPTION_SERVER = ZORGLUB'], []);
    expect(await banners()).toEqual(['ORA-12537: TNS:connection closed']);
    await configure([], ['SQLNET.ENCRYPTION_CLIENT = ZORGLUB']);
    expect(await banners()).toEqual(['ORA-12699: Native service internal error']);
    await configure([], ['SQLNET.ENCRYPTION_CLIENT = REQUIRED', 'SQLNET.ENCRYPTION_TYPES_CLIENT = (ZORGLUB)']);
    expect(await banners()).toEqual(['ORA-12649: Unknown encryption or data integrity algorithm']);
  });
});

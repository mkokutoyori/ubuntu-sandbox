/**
 * What the database may call outside, measured on Oracle 19.3: DBMS_NETWORK_ACL_ADMIN, DBA_HOST_ACES, UTL_HTTP, UTL_INADDR and a
 * database link without credentials, with a private account and small HTTP servers on local ports.
 * Captured there: the shipped entries (GSMADMIN_INTERNAL and GGSYS may resolve every host, ORACLE_OCM may resolve localhost);
 * ORA-24247 inside ORA-29273 with the frames of SYS.UTL_HTTP; ORA-12541 only once the ACL lets the call pass; `connect` and `http`
 * open UTL_HTTP but not UTL_INADDR; an entry on the name does not cover the address; `192.168.60.*` covers the addresses; the first
 * entry that names the caller decides; a definer-rights function calls with the entries of its owner; the UTL_ packages are
 * executable by PUBLIC and USER_HOST_ACES shows an account only what concerns it (the answer after a REVOKE was not measured there); SYS is not checked; ports
 * that overlap and a star inside a name are ORA-24244; the request reaches the listener even when no answer comes back (ORA-29276).
 * Not reproduced: the 60 seconds that ORA-29276 takes, UTL_TCP, UTL_SMTP and HTTPURITYPE.
 * Discriminated against the code before the change: every case falls (UTL_HTTP was unknown to SQL, the shipped list was shorter).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const LISTENING_PORT = 8080;

async function lab() {
  const fabric = new GenericSwitch('switch-generic', 'SW', 8);
  const attach = async (name: string, address: string, port: number) => {
    const host = new LinuxServer('linux-server', name);
    new Cable(`c${port}`).connect(host.getPort('eth0')!, fabric.getPort(`eth${port}`)!);
    await host.executeCommand(`sudo ip addr add ${address}/24 dev eth0`);
    await host.executeCommand('sudo ip link set eth0 up');
    return (command: string): Promise<string> => host.executeCommand(command);
  };
  const server = await attach('srv-ora', '192.168.60.10', 1);
  const web = await attach('srv-appli', '192.168.60.20', 2);
  await server("echo '192.168.60.20 srv-appli' >> /etc/hosts");
  await web('sudo systemctl start nginx');
  await web("echo 'Soleil, -4 degres' | sudo tee /var/www/html/meteo.txt");
  const sql = (logon: string, statements: string): Promise<string> =>
    server(`sqlplus -s ${logon} <<'FIN'\nSET PAGESIZE 0 FEEDBACK OFF SERVEROUTPUT ON LINESIZE 200\n${statements}\nFIN`);
  const admin = (statements: string): Promise<string> => sql('/ as sysdba', statements);
  const guest = (statements: string): Promise<string> => sql('guest/Mot26Passe', statements);
  const ace = (verb: 'APPEND' | 'REMOVE', host: string, privilege: string, principal: string, more = '', granted = true): Promise<string> =>
    admin(`BEGIN DBMS_NETWORK_ACL_ADMIN.${verb}_HOST_ACE(host => '${host}', ace => xs$ace_type(privilege_list => xs$name_list('${privilege}'), granted => ${granted ? 'TRUE' : 'FALSE'}, principal_name => '${principal}', principal_type => xs_acl.ptype_db)${more}); END;\n/`);
  await admin('CREATE USER guest IDENTIFIED BY Mot26Passe;\nGRANT CREATE SESSION, CREATE DATABASE LINK TO guest;\nCREATE USER owner26 IDENTIFIED BY Mot26Passe;');
  return { server, web, admin, guest, ace };
}

const askFor = (url: string): string => `SELECT utl_http.request('${url}') FROM dual;`;
const WEATHER = askFor('http://srv-appli/meteo.txt');

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
});

describe('what the database may call outside', () => {
  it('ships three entries that only resolve names', async () => {
    const { admin } = await lab();
    const rows = (await admin("SELECT host || '|' || ace_order || '|' || principal || '|' || privilege FROM dba_host_aces ORDER BY 1;")).trim().split(/\r?\n/);
    expect(rows).toEqual(['*|1|GSMADMIN_INTERNAL|RESOLVE', '*|2|GGSYS|RESOLVE', 'localhost|1|ORACLE_OCM|RESOLVE']);
  });

  it('refuses the call before any connection, with the frames of the package', async () => {
    const { guest } = await lab();
    const answer = await guest(WEATHER);
    expect(answer.slice(answer.indexOf('ORA-')).trim().split(/\r?\n/)).toEqual([
      'ORA-29273: HTTP request failed', 'ORA-06512: at "SYS.UTL_HTTP", line 1530', 'ORA-24247: network access denied by access control list (ACL)',
      'ORA-06512: at "SYS.UTL_HTTP", line 380', 'ORA-06512: at "SYS.UTL_HTTP", line 1470', 'ORA-06512: at line 1',
    ]);
  });

  it('lets SYS call without any entry, and names what is unreachable', async () => {
    const { admin } = await lab();
    expect(await admin(WEATHER)).toContain('Soleil, -4 degres');
    expect(await admin(askFor('http://srv-appli:81/'))).toContain('ORA-12541: TNS:no listener');
    expect(await admin(askFor('http://nowhere/'))).toContain('ORA-12545');
    expect(await admin(askFor('gopher://srv-appli/'))).toContain('ORA-29264: unknown or unsupported URL scheme');
  });

  it('decides by privilege, by the way the host is written and by port', async () => {
    const { guest, ace } = await lab();
    await ace('APPEND', 'srv-appli', 'http', 'GUEST', ', lower_port => 80');
    expect(await guest(WEATHER)).toContain('Soleil, -4 degres');
    expect(await guest(askFor('http://192.168.60.20/meteo.txt'))).toContain('ORA-24247');
    expect(await guest(askFor('http://srv-appli:81/'))).toContain('ORA-24247');
    expect(await guest("SELECT utl_inaddr.get_host_address('srv-appli') FROM dual;")).toContain('ORA-24247');
    await ace('APPEND', '192.168.60.*', 'connect', 'PUBLIC');
    expect(await guest(askFor('http://192.168.60.20/meteo.txt'))).toContain('Soleil, -4 degres');
    await ace('APPEND', 'srv-appli', 'resolve', 'GUEST');
    expect(await guest("SELECT utl_inaddr.get_host_address('srv-appli') FROM dual;")).toContain('192.168.60.20');
    expect(await guest("SELECT utl_inaddr.get_host_address('nowhere') FROM dual;")).toContain('ORA-24247');
  });

  it('follows the first entry that names the caller, and closes with the entry removed', async () => {
    const { admin, guest, ace } = await lab();
    await admin('CREATE ROLE surfers;\nGRANT surfers TO guest;');
    await ace('APPEND', 'srv-appli', 'http', 'SURFERS');
    await ace('APPEND', 'srv-appli', 'http', 'GUEST', '', false);
    expect(await guest(WEATHER)).toContain('Soleil, -4 degres');
    await ace('REMOVE', 'srv-appli', 'http', 'SURFERS');
    expect(await guest(WEATHER)).toContain('ORA-24247');
    await ace('REMOVE', 'srv-appli', 'http', 'GUEST', ', remove_empty_acl => TRUE', false);
    expect(await admin("SELECT COUNT(*) FROM dba_host_acls WHERE host = 'srv-appli';")).toMatch(/^\s*0\s*$/m);
  });

  it('refuses a star inside a name and overlapping ports', async () => {
    const { ace } = await lab();
    expect(await ace('APPEND', 'srv*appli', 'http', 'GUEST')).toContain('ORA-24244');
    await ace('APPEND', 'srv-appli', 'http', 'GUEST', ', lower_port => 80, upper_port => 90');
    expect(await ace('APPEND', 'srv-appli', 'http', 'GUEST', ', lower_port => 85, upper_port => 95')).toContain('ORA-24244');
  });

  it('calls with the entries of the owner inside a definer-rights function', async () => {
    const { admin, guest, ace } = await lab();
    await ace('APPEND', 'srv-appli', 'http', 'OWNER26');
    await admin("CREATE FUNCTION owner26.weather RETURN VARCHAR2 IS\nBEGIN\n  RETURN utl_http.request('http://srv-appli/meteo.txt');\nEND;\n/\nGRANT EXECUTE ON owner26.weather TO guest;");
    expect(await guest('SELECT owner26.weather FROM dual;')).toContain('Soleil, -4 degres');
    expect(await guest(WEATHER)).toContain('ORA-24247');
  });

  it('reads a response by pieces until the end of the body', async () => {
    const { guest, ace } = await lab();
    await ace('APPEND', 'srv-appli', 'http', 'GUEST');
    const answer = await guest(`DECLARE q utl_http.req; r utl_http.resp; l VARCHAR2(200);
BEGIN
  q := utl_http.begin_request('http://srv-appli/meteo.txt');
  r := utl_http.get_response(q);
  DBMS_OUTPUT.PUT_LINE(r.status_code || ' ' || r.reason_phrase);
  LOOP
    utl_http.read_line(r, l, TRUE);
    DBMS_OUTPUT.PUT_LINE('<' || l || '>');
  END LOOP;
EXCEPTION WHEN utl_http.end_of_body THEN
  utl_http.end_response(r);
  DBMS_OUTPUT.PUT_LINE('end');
END;
/`);
    expect(answer.trim().split(/\r?\n/)).toEqual(['200 OK', '<Soleil, -4 degres>', 'end']);
  });

  it('puts the url on the wire even when nobody answers', async () => {
    const { web, guest, ace } = await lab();
    await ace('APPEND', '*', 'http', 'PUBLIC');
    await web(`nc -l -p ${LISTENING_PORT} > loot.txt &`);
    expect(await guest(askFor(`http://srv-appli:${LISTENING_PORT}/?Anne+Dupin`))).toContain('ORA-29276: transfer timeout');
    expect(await web('head -n 2 loot.txt')).toMatch(/^GET \/\?Anne\+Dupin HTTP\/1\.1\r?\nHost: srv-appli:8080/);
  });

  it('opens a link without credentials with those of the session', async () => {
    const { guest } = await lab();
    expect(await guest("CREATE DATABASE LINK mirror USING 'srv-ora:1521/ORCL';\nSELECT username FROM user_users@mirror;")).toMatch(/^GUEST$/m);
  });

  it('belongs to PUBLIC, shows each account its own entries and disappears once revoked', async () => {
    const { admin, guest, ace } = await lab();
    const holders = await admin("SELECT table_name FROM dba_tab_privs WHERE grantee = 'PUBLIC' AND table_name LIKE 'UTL|_%' ESCAPE '|' ORDER BY 1;");
    expect(holders.trim().split(/\s+/)).toEqual(expect.arrayContaining(['UTL_FILE', 'UTL_HTTP', 'UTL_INADDR', 'UTL_SMTP', 'UTL_TCP']));
    expect(await guest('SELECT COUNT(*) FROM user_host_aces;')).toMatch(/^\s*0\s*$/m);
    await ace('APPEND', 'srv-appli', 'http', 'GUEST');
    expect(await guest("SELECT host || '|' || privilege || '|' || status FROM user_host_aces;")).toMatch(/^srv-appli\|HTTP\|GRANTED$/m);
    await admin('REVOKE EXECUTE ON utl_http FROM PUBLIC;');
    expect(await guest(WEATHER)).toContain('ORA-00904');
    expect(await guest("BEGIN DBMS_OUTPUT.PUT_LINE(utl_http.request('http://srv-appli/meteo.txt')); END;\n/")).toContain("PLS-00201: identifier 'UTL_HTTP' must be declared");
  });
});

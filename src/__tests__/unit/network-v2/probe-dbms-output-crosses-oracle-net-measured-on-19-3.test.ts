/**
 * Measured on Oracle 19.3.0.0.0 EE through @//localhost:1521/ORCL: what DBMS_OUTPUT collects is
 * printed by a SQL*Plus connected over the network as by a local one: the lines of a block that
 * succeeds, those printed before a failure, nothing under SERVEROUTPUT OFF, and the SIZE limit
 * enforced (ORU-10027).
 *
 * Before the change the SERVEROUTPUT setting never reached the server and the lines never came back:
 * 3 cases of 5 fall. The two that pass either way are the local session (witness of the block and of
 * the limit) and SERVEROUTPUT OFF (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const LOCAL = 'zn/"Zz_12345"';
const OVER_THE_NETWORK = `${LOCAL}@//localhost:1521/ORCL`;

let server: LinuxServer;

async function played(connection: string, script: string): Promise<string> {
  await server.executeCommand(`cat > /tmp/q.sql <<'E'\n${script}\nexit\nE`);
  return server.executeCommand(`su - oracle -c 'sqlplus -s ${connection.replace(/"/g, '\\"')} @/tmp/q.sql'`);
}

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'db1');
  await server.executeCommand('ifconfig lo 127.0.0.1');
  await server.executeCommand("su - oracle -c 'lsnrctl start'");
  await server.executeCommand(`cat > /tmp/u.sql <<'E'\ncreate user zn identified by "Zz_12345";\ngrant create session to zn;\nE`);
  await server.executeCommand("su - oracle -c 'sqlplus -s / as sysdba < /tmp/u.sql'");
});

const OVERFLOW = `set serveroutput on size 2000
begin for i in 1..30 loop dbms_output.put_line(rpad('x', 70, 'x')); end loop; end;
/`;

describe('DBMS_OUTPUT over Oracle Net', () => {
  it('prints the lines of a block that succeeds', async () => {
    const output = await played(OVER_THE_NETWORK, "set serveroutput on\nexec dbms_output.put_line('un')");
    expect(output).toBe('un\n\nPL/SQL procedure successfully completed.\n');
  });

  it('prints what came before a failure', async () => {
    const output = await played(OVER_THE_NETWORK, "set serveroutput on\nbegin dbms_output.put_line('avant'); raise_application_error(-20001, 'stop'); end;\n/");
    expect(output).toMatch(/^avant\nbegin /);
    expect(output).toContain('ORA-20001: stop');
  });

  it('prints nothing under SERVEROUTPUT OFF', async () => {
    const output = await played(OVER_THE_NETWORK, "set serveroutput off\nexec dbms_output.put_line('muet')");
    expect(output).toBe('\nPL/SQL procedure successfully completed.\n');
  });

  it('enforces the size limit over the network', async () => {
    const output = await played(OVER_THE_NETWORK, OVERFLOW);
    expect(output.split('\n').filter((line) => /^x{70}$/.test(line))).toHaveLength(28);
    expect(output).toContain('ORA-20000: ORU-10027: buffer overflow, limit of 2000 bytes\nORA-06512: at "SYS.DBMS_OUTPUT", line 32\nORA-06512: at "SYS.DBMS_OUTPUT", line 97\nORA-06512: at "SYS.DBMS_OUTPUT", line 112\nORA-06512: at line 1');
  });

  it('a local session prints the same (witness)', async () => {
    expect(await played(LOCAL, "set serveroutput on\nexec dbms_output.put_line('un')")).toBe('un\n\nPL/SQL procedure successfully completed.\n');
    expect(await played(LOCAL, OVERFLOW)).toContain('ORU-10027: buffer overflow, limit of 2000 bytes');
  });
});

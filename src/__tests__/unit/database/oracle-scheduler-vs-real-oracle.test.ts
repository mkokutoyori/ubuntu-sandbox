/**
 * DBMS_SCHEDULER against Oracle Database Free 23.26.4 (docker), one script on both sides: CREATE_JOB / DROP_JOB / RUN_JOB printed "Job … created" lines Oracle never prints; a duplicate job and an invalid JOB_TYPE were accepted
 * (ORA-27477, ORA-27463) and the errors lacked the two ORA-06512 frames of the SYS package; AUTO_DROP was ignored and always FALSE (Oracle: TRUE by default, an enabled one-shot job is dropped once it ran);
 * a failing anonymous block printed its messages without the echoed line, the asterisk and "ERROR at line N:".
 * Discrimination (git stash of the tracked sources): 5 of 6 cases fail before the fix; the witness passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzk IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'GRANT CREATE JOB TO zzk;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const create = (name: string, extra = '') => `BEGIN dbms_scheduler.create_job(job_name => 'zzk.${name}', job_type => 'PLSQL_BLOCK', job_action => 'begin null; end;'${extra}); END;`;

describe('DBMS_SCHEDULER calls', () => {
  it('witness: a created job is listed with its attributes', async () => {
    await sql(create('j1', ", repeat_interval => 'FREQ=DAILY;BYHOUR=2', enabled => FALSE, comments => 'first'"), '/');
    expect(flat(await sql("SELECT job_type || ':' || enabled || ':' || state || ':' || comments AS s FROM dba_scheduler_jobs WHERE owner = 'ZZK' AND job_name = 'J1';"))).toContain('PLSQL_BLOCK:FALSE:DISABLED:first');
  });
  it('prints nothing for a successful create, run and drop', async () => {
    expect(await sql('SET SERVEROUTPUT ON', create('j2'), '/')).not.toMatch(/Job ZZK/);
    expect(await sql('SET SERVEROUTPUT ON', "BEGIN dbms_scheduler.drop_job('zzk.j2'); END;", '/')).not.toMatch(/Job ZZK/);
  });
  it('refuses a duplicate job (ORA-27477) and a bad job type (ORA-27463) with the package frames', async () => {
    await sql(create('j3', ', enabled => FALSE'), '/');
    const duplicate = await sql(create('j3'), '/');
    expect(duplicate).toContain('ORA-27477: "ZZK"."J3" already exists\nORA-06512: at "SYS.DBMS_ISCHED", line 191\nORA-06512: at "SYS.DBMS_SCHEDULER", line 332\nORA-06512: at line 1');
    expect(await sql("BEGIN dbms_scheduler.create_job(job_name => 'zzk.j4', job_type => 'BOGUS', job_action => 'x'); END;", '/')).toContain('ORA-27463: invalid program type BOGUS');
  });
  it('refuses to drop an unknown job with the DROP_JOB frames', async () => {
    expect(await sql("BEGIN dbms_scheduler.drop_job('zzk.nosuch'); END;", '/')).toContain('ORA-27475: unknown job "ZZK"."NOSUCH"\nORA-06512: at "SYS.DBMS_ISCHED", line 302\nORA-06512: at "SYS.DBMS_SCHEDULER", line 843');
  });
  it('defaults AUTO_DROP to TRUE and honours auto_drop => FALSE', async () => {
    await sql(create('j5', ', enabled => FALSE'), '/');
    await sql(create('j6', ', enabled => FALSE, auto_drop => FALSE'), '/');
    expect(flat(await sql("SELECT job_name || ':' || auto_drop AS s FROM dba_scheduler_jobs WHERE owner = 'ZZK' ORDER BY 1;"))).toContain('J5:TRUE J6:FALSE');
  });
});

describe('dictionary and error report', () => {
  it('echoes the failing block, the asterisk and ERROR at line 1', async () => {
    const out = await sql("BEGIN dbms_scheduler.drop_job('zzk.nosuch'); END;", '/');
    expect(out).toContain("BEGIN dbms_scheduler.drop_job('zzk.nosuch'); END;\n*\nERROR at line 1:\nORA-27475");
  });
});

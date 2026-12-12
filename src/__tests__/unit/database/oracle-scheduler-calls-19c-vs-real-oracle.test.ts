/**
 * DBMS_SCHEDULER measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b89-b91: repeat_interval is validated when the job is created or altered (ORA-27412 for an unknown identifier, ORA-27465 chain when it does not start with FREQ, ORA-27414 and ORA-27416 for bad BYHOUR and BYDAY), ENABLE/DISABLE/SET_ATTRIBUTE of a missing job are ORA-27476 with the 19c package frames, an unknown attribute is ORA-27469, a PLSQL_BLOCK action such as null; runs wrapped in BEGIN..END, and RUN_JOB leaves the job's state alone.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (a valid interval is accepted) passes either way.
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

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});



const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);
const create = (interval: string) => `begin dbms_scheduler.create_job(job_name=>'j3', job_type=>'PLSQL_BLOCK', job_action=>'null;', repeat_interval=>'${interval}', enabled=>false); end;`;
const frames = (a: number, b: number) => `ORA-06512: at "SYS.DBMS_ISCHED", line ${a}\nORA-06512: at "SYS.DBMS_SCHEDULER", line ${b}`;

describe('DBMS_SCHEDULER calls vs a real Oracle 19c', () => {
  it('witness: a valid interval is accepted', async () => {
    expect(await sql(create('FREQ=DAILY;BYHOUR=3'), '/')).toContain('PL/SQL procedure successfully completed.');
  });
  it('an unknown frequency is ORA-27412 with the owner-qualified token', async () => {
    const out = await sql(create('FREQ=NOPE'), '/');
    expect(out).toContain(`ORA-27412: repeat interval or calendar contains invalid identifier: "SYS"."NOPE"\n${frames(175, 286)}`);
  });
  it('an interval that does not start with FREQ is the ORA-27465 chain', async () => {
    const out = await sql(create('INTERVAL=2'), '/');
    expect(out).toContain('ORA-27465: invalid value INTERVAL=2 for attribute REPEAT_INTERVAL\nORA-27420: Following  message from PL/SQL interval interpreter\nORA-00907: missing right parenthesis\nORA-27420: Following  message from ICAL interval interpreter\nORA-27415: repeat interval or calendar must start with a frequency clause');
  });
  it('BYHOUR and BYDAY values are checked', async () => {
    expect(await sql(create('FREQ=DAILY;BYHOUR=25'), '/')).toContain('ORA-27414: Invalid BYHOUR clause value');
    expect(await sql(create('FREQ=DAILY;BYDAY=XYZ'), '/')).toContain('ORA-27416: BYDAY clause in repeat interval or calendar contains an invalid weekday');
  });
  it('disabling or altering a missing job is ORA-27476 and a bad attribute ORA-27469', async () => {
    const disable = await sql("begin dbms_scheduler.disable('nope'); end;", '/');
    expect(disable).toContain(`ORA-27476: "SYS"."NOPE" does not exist\n${frames(3229, 2966)}`);
    await sql(create('FREQ=DAILY'), '/');
    const attribute = await sql("begin dbms_scheduler.set_attribute('j3','nope','x'); end;", '/');
    expect(attribute).toContain(`ORA-27469: NOPE is not a valid job attribute\n${frames(3246, 3150)}`);
  });
  it('run_job runs a bare null; action and leaves the job disabled', async () => {
    await sql(create('FREQ=DAILY'), '/');
    const out = await sql("begin dbms_scheduler.run_job('j3'); end;", '/', 'select state, run_count from user_scheduler_jobs;');
    expect(out).toContain('DISABLED');
    expect(out).not.toContain('ORA-');
  });
});

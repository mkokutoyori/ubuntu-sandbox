/**
 * Static dictionary views captured from Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b106 and b107: DBA_AUTOTASK_*, DBA_ADVISOR_*, DBA_SCHEDULER_GROUPS, DBA_SQL_MANAGEMENT_CONFIG, V$SQL_HINT, V$SQLCOMMAND, V$BACKUP_DEVICE and others were missing (ORA-00942); they now answer the rows of the real instance.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (DBA_USERS still answers) passes either way.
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

describe('captured 19c dictionary views', () => {
  it('lists the autotask clients', async () => {
    const out = await sql('select client_name from dba_autotask_client order by 1;');
    expect(out).toContain('auto optimizer stats collection');
    expect(out).toContain('auto space advisor');
    expect(out).toContain('sql tuning advisor');
  });
  it('lists the autotask operations', async () => {
    expect(await sql('select count(*) from dba_autotask_operation;')).not.toContain('ORA-00942');
  });
  it('has the SQL management configuration', async () => {
    expect(await sql('select parameter_name from dba_sql_management_config order by 1;')).toContain('SPACE_BUDGET_PERCENT');
  });
  it('has the SQL hints', async () => {
    expect(await sql('select count(*) from v$sql_hint;')).not.toContain('ORA-00942');
  });
  it('has the advisor definitions', async () => {
    expect(await sql('select advisor_name from dba_advisor_definitions order by 1;')).toContain('SQL Tuning Advisor');
  });
  it('has the backup devices view', async () => {
    expect(await sql('select count(*) from v$backup_device;')).not.toContain('ORA-00942');
  });
  it('witness: DBA_USERS still answers', async () => {
    expect(await sql('select username from dba_users where username = \'SYS\';')).toContain('SYS');
  });
});

/**
 * Measured on RMAN 23.26.4 (Docker container `ora`): REPORT SCHEMA ends with `List of Temporary Files`, one row per tempfile of the database
 * (`File Size(MB) Tablespace Maxsize(MB) Tempfile Name`), Maxsize(MB) 32767 for an autoextensible file without limit (34359721984 bytes, floored).
 * The simulator printed ONE hard-coded row (TEMP, 100 MB, 32768, /u01/app/oracle/oradata/ORCL/temp01.dbf) whatever the database held: a second
 * temporary tablespace never appeared and V$TEMPFILE could contradict the report. The rows now come from OracleStorage.listTempfiles(), the enumeration
 * V$TEMPFILE also reads.
 * Discriminated with git stash on src: 2 of the 3 cases fall; the first (TEMOIN, the seeded TEMP row) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('REPORT SCHEMA temporary files', () => {
  it('TEMOIN — lists the seeded TEMP file under the measured header', () => {
    const out = rman('REPORT SCHEMA;');
    expect(out).toContain('List of Temporary Files\n=======================\nFile Size(MB) Tablespace           Maxsize(MB) Tempfile Name\n---- -------- -------------------- ----------- --------------------\n');
    expect(out).toMatch(/\n1 +\d+ +TEMP +\d+ +\S+temp01\.dbf/);
  });

  it('lists a second temporary tablespace created in the database', () => {
    lab.sql(lab.prod, "CREATE TEMPORARY TABLESPACE TMP2 TEMPFILE '/u01/app/oracle/oradata/ORCL/tmp2_01.dbf' SIZE 50M AUTOEXTEND ON;");
    expect(rman('REPORT SCHEMA;')).toMatch(/\n2 +50 +TMP2 +32767 +\/u01\/app\/oracle\/oradata\/ORCL\/tmp2_01\.dbf/);
  });

  it('gives an autoextensible tempfile without limit the 32767 MB the real tool prints', () => {
    expect(rman('REPORT SCHEMA;')).toMatch(/\n1 +\d+ +TEMP +32767 /);
  });
});

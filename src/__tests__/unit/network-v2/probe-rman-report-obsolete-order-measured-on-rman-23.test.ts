/**
 * Measured on RMAN 23.26.4 (Docker container `ora`): REPORT OBSOLETE REDUNDANCY 1 lists its `Backup Set` / `Backup Piece` pairs by ascending key (14, 15, 16, 18, 20, ...), whatever the
 * kind of set; the simulator listed them newest first, so a newer archived log set came before an older database set.
 * Discriminated with git stash on src/terminal: the ascending-key case falls; the witness (the older database set and the newer archived log set are both reported) passes either way.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  for (const statement of ['BACKUP DATABASE;', "BACKUP ARCHIVELOG ALL TAG 'A1';", 'BACKUP DATABASE;', "BACKUP ARCHIVELOG ALL TAG 'A2';"]) lab.rman(lab.prod, `CONNECT TARGET /;\n${statement}`);
});

describe('REPORT OBSOLETE', () => {
  it('lists the obsolete sets by ascending key', () => {
    const output = lab.rman(lab.prod, 'CONNECT TARGET /;\nREPORT OBSOLETE REDUNDANCY 1;');
    const keys = [...output.matchAll(/^Backup Set +(\d+) /gm)].map(match => Number(match[1]));
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
  });

  it('WITNESS: the older database set and the older archived log set are both reported', () => {
    const output = lab.rman(lab.prod, 'CONNECT TARGET /;\nREPORT OBSOLETE REDUNDANCY 1;');
    expect(output).toContain('_nnndf_');
    expect(output).toContain('_annnn_A1_');
  });
});

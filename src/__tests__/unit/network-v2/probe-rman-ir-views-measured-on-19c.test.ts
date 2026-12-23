/**
 * V$IR_FAILURE, V$IR_FAILURE_SET, V$IR_REPAIR and V$IR_MANUAL_CHECKLIST, measured on Oracle 19.3 EE (container ora19; the 19c reference has no page for them): DESC, then the rows before and after ADVISE FAILURE, after REPAIR FAILURE and after a
 * failure without automatic repair. A parent and its children are rows of the same view (PARENT_ID, CHILD_COUNT, which falls to 0 once closed), a failure is there before any LIST FAILURE, V$IR_FAILURE_SET names the children and never their parent,
 * REPAIR_ID is ADVISE_ID + 1, and V$IR_REPAIR.STATUS stays NOT RUN after a successful repair.
 * Discriminated with git stash on src/database and src/terminal: every case but the witness falls.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const DATA = '/u01/app/oracle/oradata/ORCL';
const FILES = [`${DATA}/refuge01.dbf`, `${DATA}/soins01.dbf`];
let lab: RmanLab;

const sql = (...statements: string[]): string => statements.map(statement => lab.sql(lab.prod, statement)).join('\n');
const rman = (...lines: string[]): string => {
  const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return lines.map(line => subShell.processLine(line).output.join('\n')).join('\n');
};
const rows = (columns: string, view: string): string[] => {
  const { subShell } = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba']);
  subShell.processLine('SET HEADING OFF FEEDBACK OFF LINESIZE 400 PAGESIZE 0');
  return subShell.processLine(`SELECT ${columns.split(',').map(column => column.replaceAll(';', ',')).join(` || '|' || `)} FROM ${view};`).output.join('\n').split('\n').map(line => line.trim()).filter(line => line !== '');
};
const failures = (): string[] => rows('failure_id,parent_id,child_count,priority,status,description', 'v$ir_failure ORDER BY failure_id');
const lose = (...files: string[]): void => files.forEach(file => lab.sh(lab.prod, `rm ${file}`));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', ...FILES.map((file, index) => `CREATE TABLESPACE t${index} DATAFILE '${file}' SIZE 50M;`));
});

it('WITNESS — a lost datafile is listed by RMAN', () => {
  lose(FILES[0]);
  expect(rman('LIST FAILURE;')).toContain('One or more non-system datafiles are missing');
});

it('have the columns of 19.3', () => {
  const described = (view: string): string[] => sql(`DESC ${view}`).split('\n').map(line => line.trim().split(/\s+/)[0]).filter(word => /^[A-Z_]{4,}$/.test(word));
  expect(described('v$ir_failure')).toEqual(['FAILURE_ID', 'PARENT_ID', 'CHILD_COUNT', 'CLASS_NAME', 'TIME_DETECTED', 'MODIFIED', 'DESCRIPTION', 'IMPACTS', 'PRIORITY', 'STATUS', 'CON_ID']);
  expect(described('v$ir_failure_set')).toEqual(['ADVISE_ID', 'FAILURE_ID', 'MANUAL_REPAIRS_ONLY', 'CON_ID']);
  expect(described('v$ir_manual_checklist')).toEqual(['ADVISE_ID', 'RANK', 'REQUIRED', 'MESSAGE', 'CON_ID']);
  expect(described('v$ir_repair')).toHaveLength(13);
});

describe('two datafiles lost', () => {
  beforeEach(() => { rman('BACKUP DATABASE;'); lose(...FILES); });

  it('are a parent and two children, before any LIST FAILURE', () => {
    const [parent, first, second] = failures();
    const id = parent.split('|')[0];
    expect(parent).toBe(`${id}|0|2|HIGH|OPEN|One or more non-system datafiles are missing`);
    expect(first).toMatch(new RegExp(`^\\d+\\|${id}\\|0\\|HIGH\\|OPEN\\|Datafile \\d+: '${FILES[0]}' is missing$`));
    expect(second).toContain(FILES[1]);
    expect(rman('LIST FAILURE;')).toMatch(new RegExp(`^${id} +HIGH +OPEN`, 'm'));
    expect(rows('class_name,impacts', 'v$ir_failure WHERE parent_id = 0')).toEqual(['PERSISTENT_DATA|See impact for individual child failures']);
  });

  it('MODIFIED is empty on an open child and dated once closed', () => {
    expect(rows('NVL2(modified;1;0)', 'v$ir_failure WHERE parent_id > 0')).toEqual(['0', '0']);
    rman('LIST FAILURE;', 'ADVISE FAILURE;', 'REPAIR FAILURE NOPROMPT;', 'LIST FAILURE;');
    expect(rows('COUNT(modified)', 'v$ir_failure')).toEqual(['3']);
  });

  it('ADVISE FAILURE records the children, the repair and the optional checklist', () => {
    const children = failures().slice(1).map(row => row.split('|')[0]);
    const script = /Repair script: (\S+)/.exec(rman('LIST FAILURE;', 'ADVISE FAILURE;'))![1];
    const [repair] = rows('advise_id,(repair_id - advise_id),summary,rank,estimated_data_loss,repair_script,status', 'v$ir_repair');
    const advise = repair.split('|')[0];
    expect(repair).toBe(`${advise}|1|NO DATA LOSS|1|UNKNOWN|${script}|NOT RUN`);
    expect(rows('advise_id,failure_id,manual_repairs_only', 'v$ir_failure_set')).toEqual(children.map(child => `${advise}|${child}|NO`));
    expect(rows('advise_id,rank,required,message', 'v$ir_manual_checklist')).toEqual(FILES.map((file, rank) => `${advise}|${rank}|NO|If file ${file} was unintentionally renamed or moved, restore it`));
  });

  it('REPAIR FAILURE closes them, without a child count, and leaves the repair NOT RUN', () => {
    rman('LIST FAILURE;', 'ADVISE FAILURE;', 'REPAIR FAILURE NOPROMPT;', 'LIST FAILURE;');
    expect(failures().map(row => row.split('|').slice(2, 5).join('|'))).toEqual(Array(3).fill('0|HIGH|CLOSED'));
    expect(rows('status,NVL2(executed;1;0)', 'v$ir_repair')).toEqual(['NOT RUN|0']);
  });

  it('a child repaired alone is closed while its parent stays open', () => {
    rman('LIST FAILURE;', "SQL 'ALTER DATABASE DATAFILE 5 OFFLINE';", 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;', "SQL 'ALTER DATABASE DATAFILE 5 ONLINE';", 'LIST FAILURE;');
    expect(failures().map(row => row.split('|')[4])).toEqual(['OPEN', 'CLOSED', 'OPEN']);
  });
});

it('without a backup the repair is manual only and the checklist is required', () => {
  lose(FILES[0]);
  rman('LIST FAILURE;', 'ADVISE FAILURE;');
  expect(rows('COUNT(*)', 'v$ir_repair')).toEqual(['0']);
  expect(rows('manual_repairs_only', 'v$ir_failure_set')).toEqual(['YES']);
  expect(rows('required', 'v$ir_manual_checklist')).toEqual(['YES', 'YES']);
});

/**
 * The three closing lines of RESTORE ... PREVIEW, measured on RMAN 23.26.4 (container ora, FREE): `restore database|tablespace|datafile preview` printed
 *   recovery will be done up to SCN 12226388 / Media recovery start SCN is 12088994 / Recovery must be done beyond SCN 12088996 (database) or 12088994 (datafile 1, tablespace users) to clear datafile fuzziness.
 * Start is the lowest checkpoint SCN of the restored datafiles, `beyond` the highest one, and `up to` the next SCN of the last archived log listed (the same 12226388 whatever the scope). The simulator printed the lowest checkpoint as `up to` and `start`,
 * and put the archived-log SCN on the `beyond` line. Unmeasured and left as they were: `up to` without any archived log, and with UNTIL SCN (the only transcript errored with RMAN-20208).
 * Also measured: the archived logs are listed like `list archivelog` (title with db_unique_name, one blank line after each entry) and a datafile or tablespace preview lists only the restored files of each backup set (the set keeps its full size).
 * Discriminated with git stash on src/terminal: the 5 first cases fall before the earlier commit of this probe; the summary case falls alone against it; `preview recall` passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (...lines: string[]): string => lab.prod.executeShellCommandSync(`printf '${lines.join('\n').replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
});

function previewAfterBackup(preview: string): string {
  batch('backup database;');
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  return batch(preview);
}

function closing(out: string): { upTo: number; start: number; beyond: number } {
  return {
    upTo: Number(/recovery will be done up to SCN (\d+)/.exec(out)?.[1]),
    start: Number(/Media recovery start SCN is (\d+)/.exec(out)?.[1]),
    beyond: Number(/Recovery must be done beyond SCN (\d+) to clear datafile fuzziness/.exec(out)?.[1]),
  };
}

describe('RESTORE PREVIEW closing lines', () => {
  it('the preview lists the backup sets and the archived logs like list archivelog', () => {
    const out = previewAfterBackup('restore database preview;');
    expect(out).toContain('List of Backup Sets');
    expect(out).toMatch(/List of Archived Log Copies for database with db_unique_name \w+\n=+\n\nKey +Thrd +Seq +S +Low Time/);
  });
  it('database: start is the lowest checkpoint, beyond the highest, up to the end of the archived logs', () => {
    const out = previewAfterBackup('restore database preview;');
    const checkpoints = [...out.slice(out.lastIndexOf('List of Datafiles')).matchAll(/^\s+\d+\s+Full\s+(\d+)\s/gm)].map(match => Number(match[1]));
    const { upTo, start, beyond } = closing(out);
    expect(start).toBe(Math.min(...checkpoints));
    expect(beyond).toBe(Math.max(...checkpoints));
    expect(upTo).toBeGreaterThan(beyond);
  });
  it('datafile: only that file is listed in its backup set', () => {
    const out = previewAfterBackup('restore datafile 1 preview;');
    expect([...out.matchAll(/^\s+\d+\s+Full\s+\d+\s/gm)].length).toBe(1);
  });
  it('datafile: beyond is the checkpoint of that file only', () => {
    const out = previewAfterBackup('restore datafile 1 preview;');
    const { upTo, start, beyond } = closing(out);
    expect(start).toBe(beyond);
    expect(upTo).toBeGreaterThan(beyond);
  });
  it('preview summary lists the sets as the summary table', () => {
    const out = previewAfterBackup('restore database preview summary;');
    expect(out).toContain('List of Backups\n===============');
    expect(out).toContain('Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag');
    expect(out).not.toContain('List of Backup Sets');
    expect(out).toContain('recovery will be done up to SCN');
  });
  it('validate header lists the sets then one validation line', () => {
    batch('backup database;');
    const out = batch('restore database validate header;');
    expect(out).toContain('List of Backup Sets');
    expect(out).toMatch(/validation succeeded for backup piece\nFinished restore at/);
    expect(out).not.toContain('starting validation of datafile backup set');
  });
  it('plain validate keeps the per-piece validation lines', () => {
    batch('backup database;');
    expect(batch('restore database validate;')).toContain('starting validation of datafile backup set');
  });
  it('controlfile preview lists the autobackup set and the three SCN lines of its checkpoint', () => {
    batch('configure controlfile autobackup on;', 'backup database;');
    const out = batch('restore controlfile preview;');
    expect(out).toContain('List of Backup Sets');
    expect(out).toMatch(/Control File Included: Ckp SCN: \d+/);
    const { upTo, start, beyond } = closing(out);
    expect(start).toBe(upTo);
    expect(beyond).toBe(upTo);
    expect(out).toMatch(/Finished restore at/);
  });
  it('spfile preview lists the set with the spfile lines and nothing else', () => {
    batch('configure controlfile autobackup on;', 'backup database;');
    const out = batch('restore spfile preview;');
    expect(out).toContain('SPFILE Included: Modification time:');
    expect(out).not.toContain('recovery will be done up to SCN');
    expect(out).toMatch(/Finished restore at/);
  });
  it('preview recall is read as preview', () => {
    expect(previewAfterBackup('restore database preview recall;')).toContain('List of Backup Sets');
  });
  it('tablespace: same lines as the datafile', () => {
    const out = previewAfterBackup('restore tablespace users preview;');
    const { upTo, start, beyond } = closing(out);
    expect(start).toBe(beyond);
    expect(upTo).toBeGreaterThan(beyond);
  });
});

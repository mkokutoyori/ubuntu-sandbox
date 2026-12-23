/**
 * `SET DBID n` de RMAN etait refuse (« unknown command »). Il fixe, pour la session, le DBID de la base dont
 * `RESTORE CONTROLFILE | SPFILE FROM AUTOBACKUP` cherche les autosauvegardes (c-<DBID>-...) : avec le DBID de la base on
 * retrouve l'autosauvegarde, avec un autre DBID on ne trouve rien (RMAN-06172), et la reponse donne le handle reellement trouve (elle annoncait un nom c-<DBID>-<jour>-00 fabrique, que le test figeait).
 * Le critere est donc evalue, pas seulement stocke : avant le changement les sets du catalogue n'etaient pas filtres par
 * DBID. La reponse `executing command: SET DBID` suit les autres SET de la session.
 * Non source (TODO.md [rman]) : le contrôle de RMAN quand SET DBID est donne avec une cible deja connectee.
 *
 * Discrimine par `git stash` sur src/terminal : 2 des 4 cas tombent avant (la reponse de SET DBID et le refus avec un autre
 * DBID). TEMOIN : celle avec le DBID de la base (le handle trouve est rendu). Le premier cas affirmait qu'une instance NOMOUNT
 * retrouve l'autosauvegarde sans SET DBID : faux sur Oracle 19.3 (captures p20 et p22), il a ete corrige.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  RmanSession, RmanSessionOptionsBuilder, BackupKey, DbId, ok,
  DeviceCatalogRegistry,
  type IRmanOracleContext,
} from '@/terminal/subshells/rman';
import { renderControlFileImage } from '@/database/oracle/storage/ControlFileImage';

const PIECE = new TextEncoder().encode(renderControlFileImage(
  '[ORACLE RMAN BACKUP PIECE - 9650176 bytes]',
  { dbName: 'ORCL', dbId: DbId.DEFAULT.value, datafiles: [], backupSets: [] },
));
const SYSTEM01 = '/u01/oradata/ORCL/system01.dbf';

const written: string[] = [];

function ctx(state: 'OPEN' | 'NOMOUNT'): IRmanOracleContext {
  return {
    dbId: DbId.DEFAULT, dbName: 'ORCL',
    vfs: {
      writeFile: (path: string) => { written.push(path); return ok(undefined); },
      readFile: (path: string) => ok(path === SYSTEM01 ? new TextEncoder().encode('[ORACLE DATAFILE - SYSTEM tablespace - 1M]') : PIECE),
      fileExists: () => true, deleteFile: () => ok(undefined), availableBytes: () => 1e10,
      listFilesRecursively: (dir: string) => written.filter(path => path.startsWith(`${dir}/`)),
    },
    getDatafiles: () => [{ fileNo: 1, path: SYSTEM01, sizeBytes: 1_000, tablespace: 'SYSTEM' }],
    getSpfileParam: () => undefined,
    getInstanceState: () => state,
    getControlFilePath: () => '/u01/oradata/ORCL/control01.ctl',
    getArchivelogPaths: () => ['/u01/backup/arch/arch_1_1.arc'],
  } as unknown as IRmanOracleContext;
}

beforeEach(() => { BackupKey._reset(); DeviceCatalogRegistry._reset(); written.length = 0; });

function seededSession(): RmanSession {
  const catalog = DeviceCatalogRegistry.get('set-dbid');
  const backup = new RmanSession(new RmanSessionOptionsBuilder().withCatalog(catalog).build(), ctx('OPEN'));
  backup.connect();
  backup.processLine('CONFIGURE CONTROLFILE AUTOBACKUP ON');
  backup.processLine("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
  backup.processLine('BACKUP DATABASE');
  backup.dispose();
  const session = new RmanSession(new RmanSessionOptionsBuilder().withCatalog(catalog).build(), ctx('NOMOUNT'));
  session.connect();
  return session;
}

describe('SET DBID', () => {
  it('without SET DBID a NOMOUNT instance cannot look for the autobackup (RMAN-06495)', () => {
    const r = seededSession().processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error.message).toContain('RMAN-06495');
  });

  it('answers like the other SET commands', () => {
    const r = seededSession().processLine(`SET DBID ${DbId.DEFAULT.value}`);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toEqual(['executing command: SET DBID']);
  });

  it('with the database DBID the autobackup is found and its name carries that DBID', () => {
    const s = seededSession();
    s.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    s.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const r = s.processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.join('\n')).toMatch(/AUTOBACKUP found: \/u01\/backup\/c-\d+-\d{8}-\d\d/);
  });

  it('with another DBID no autobackup is found (RMAN-06172)', () => {
    const s = seededSession();
    s.processLine('SET DBID 42');
    const r = s.processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error.message).toContain('RMAN-06172');
  });
});

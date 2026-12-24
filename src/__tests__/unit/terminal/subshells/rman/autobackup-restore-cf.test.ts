/**
 * CONTROLFILE AUTOBACKUP + RESTORE CONTROLFILE FROM AUTOBACKUP.
 *
 * Quand `CONFIGURE CONTROLFILE AUTOBACKUP ON`, chaque BACKUP DATABASE
 * (ou DATAFILE / TABLESPACE / INCREMENTAL / ARCHIVELOG) doit
 * automatiquement enchaîner un BACKUP CONTROLFILE tagué AUTOBACKUP.
 *
 * Inversement, RESTORE CONTROLFILE FROM AUTOBACKUP doit n'être accepté
 * qu'en NOMOUNT/MOUNT et émettre les lignes canoniques Oracle.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  RmanSession, RmanSessionOptionsBuilder, BackupKey, DbId, ok,
  DeviceCatalogRegistry,
  type IRmanOracleContext, type RmanEvent,
} from '@/terminal/subshells/rman';
import { renderControlFileImage } from '@/database/oracle/storage/ControlFileImage';

// Depuis le lot R5, RESTORE CONTROLFILE LIT la pièce et refuse ce qui
// n'est pas une copie valide du fichier de contrôle (RMAN-06172, dans les
// mots mêmes d'Oracle). Le double doit donc rendre une vraie image, là où
// un Uint8Array vide suffisait quand la commande ne faisait qu'imprimer.
const AUTOBACKUP_PIECE = new TextEncoder().encode(renderControlFileImage(
  '[ORACLE RMAN BACKUP PIECE - 9650176 bytes]',
  { dbName: 'ORCL', dbId: DbId.DEFAULT.value, datafiles: [], backupSets: [], spfile: "*.db_name='ORCL'\n" },
));

// Ce double rendait la MEME image pour tout chemin, y compris pour le
// datafile : celui-ci se lisait donc comme une piece de sauvegarde.
// Tant que BACKUP ne lisait pas ses fichiers d'entree, cela ne se
// voyait pas ; depuis qu'il les lit pour compter les blocs corrompus,
// un datafile qui n'en est pas un fait refuser la sauvegarde — a juste
// titre. Le faux disque repond desormais selon le chemin demande.
const DATAFILE_IMAGE = new TextEncoder().encode(
  '[ORACLE DATAFILE - SYSTEM tablespace - 1M]');
const SYSTEM01 = '/u01/oradata/ORCL/system01.dbf';
const USERS01 = '/u01/oradata/ORCL/users01.dbf';

const written = new Map<string, Uint8Array>();

function ctx(state: 'OPEN' | 'MOUNT' | 'NOMOUNT' | 'SHUTDOWN'): IRmanOracleContext {
  return {
    dbId: DbId.DEFAULT, dbName: 'ORCL',
    vfs: {
      writeFile: (path: string, data: Uint8Array) => { written.set(path, data); return ok(undefined); },
      readFile: (path: string) => ok(path === SYSTEM01 || path === USERS01 ? DATAFILE_IMAGE : written.get(path) ?? AUTOBACKUP_PIECE),
      fileExists: () => true, deleteFile: () => ok(undefined), availableBytes: () => 1e10,
      listFilesRecursively: (dir: string) => [...written.keys()].filter(path => path.startsWith(`${dir}/`)),
    },
    getDatafiles: () => [
      { fileNo: 1, path: SYSTEM01, sizeBytes: 1_000, tablespace: 'SYSTEM' },
      { fileNo: 4, path: USERS01, sizeBytes: 1_000, tablespace: 'USERS' },
    ],
    getSpfileParam: () => undefined,
    readSpfile: () => "*.db_name='ORCL'\n",
    getInstanceState: () => state,
    getControlFilePath: () => '/u01/oradata/ORCL/control01.ctl',
    getArchivelogPaths: () => ['/u01/backup/arch/arch_1_1.arc'],
  } as unknown as IRmanOracleContext;
}

describe('CONTROLFILE AUTOBACKUP — auto-trigger', () => {
  beforeEach(() => { BackupKey._reset(); DeviceCatalogRegistry._reset(); written.clear(); });

  it('after BACKUP DATABASE with AUTOBACKUP ON, a CF backup is recorded', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('OPEN'));
    s.connect();
    s.processLine('CONFIGURE CONTROLFILE AUTOBACKUP ON');
    const tags: string[] = [];
    const operations: string[] = [];
    s.events$.subscribe(e => {
      if (e.type === 'JOB_STARTED') operations.push(e.operation);
      if (e.type === 'BACKUP_SET_COMPLETE') {
        tags.push((e as Extract<RmanEvent, { type: 'BACKUP_SET_COMPLETE' }>).tag.label);
      }
    });
    s.processLine('BACKUP DATABASE');
    // Two backup sets: the DB one + the AUTOBACKUP CF one
    expect(tags.length).toBe(2);
    expect(operations).toEqual(['BACKUP_DATABASE', 'AUTOBACKUP_CONTROLFILE']);
  });

  it('with AUTOBACKUP OFF, the control file and SPFILE travel in a second set, not in an autobackup', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('OPEN'));
    s.connect();
    s.processLine('CONFIGURE CONTROLFILE AUTOBACKUP OFF');
    const tags: string[] = [];
    const operations: string[] = [];
    s.events$.subscribe(e => {
      if (e.type === 'JOB_STARTED') operations.push(e.operation);
      if (e.type === 'BACKUP_SET_COMPLETE') {
        tags.push((e as Extract<RmanEvent, { type: 'BACKUP_SET_COMPLETE' }>).tag.label);
      }
    });
    s.processLine('BACKUP DATABASE');
    expect(tags.length).toBe(2);
    expect(operations).not.toContain('AUTOBACKUP_CONTROLFILE');
  });

  it('BACKUP CURRENT CONTROLFILE is followed by one autobackup, which does not recurse', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('OPEN'));
    s.connect();
    s.processLine('CONFIGURE CONTROLFILE AUTOBACKUP ON');
    const tags: string[] = [];
    const operations: string[] = [];
    s.events$.subscribe(e => {
      if (e.type === 'JOB_STARTED') operations.push(e.operation);
      if (e.type === 'BACKUP_SET_COMPLETE') {
        tags.push((e as Extract<RmanEvent, { type: 'BACKUP_SET_COMPLETE' }>).tag.label);
      }
    });
    s.processLine('BACKUP CURRENT CONTROLFILE');
    expect(tags.length).toBe(2);
    expect(operations.filter(operation => operation === 'AUTOBACKUP_CONTROLFILE')).toHaveLength(1);
  });

  it('BACKUP TABLESPACE and BACKUP DATAFILE also trigger the autobackup', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('OPEN'));
    s.connect();
    s.processLine('CONFIGURE CONTROLFILE AUTOBACKUP ON');
    const tags: string[] = [];
    const operations: string[] = [];
    s.events$.subscribe(e => {
      if (e.type === 'JOB_STARTED') operations.push(e.operation);
      if (e.type === 'BACKUP_SET_COMPLETE') {
        tags.push((e as Extract<RmanEvent, { type: 'BACKUP_SET_COMPLETE' }>).tag.label);
      }
    });
    s.processLine('BACKUP TABLESPACE USERS');
    s.processLine('BACKUP DATAFILE 1');
    // 2 explicit backups + 2 AUTOBACKUP = 4
    expect(tags.length).toBe(4);
    expect(operations.filter(op => op === 'AUTOBACKUP_CONTROLFILE').length).toBe(2);
  });
});

describe('RESTORE CONTROLFILE FROM AUTOBACKUP', () => {
  beforeEach(() => { BackupKey._reset(); DeviceCatalogRegistry._reset(); written.clear(); });

  /** Seeds a shared catalog with a real CONTROLFILE/AUTOBACKUP backup set,
   *  the way a real operator would before ever attempting the restore. */
  function seedAutobackup(catalog: ReturnType<typeof DeviceCatalogRegistry.get>): void {
    const sBackup = new RmanSession(
      new RmanSessionOptionsBuilder().withCatalog(catalog).build(), ctx('OPEN'),
    );
    sBackup.connect();
    sBackup.processLine('CONFIGURE CONTROLFILE AUTOBACKUP ON');
    sBackup.processLine("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    sBackup.processLine('BACKUP DATABASE');
    sBackup.dispose();
  }

  it('rejects when instance is OPEN', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('OPEN'));
    s.connect();
    s.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    s.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const r = s.processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error.message).toContain('RMAN-06496: must use the TO clause when the database is mounted or open');
  });

  it('fails with RMAN-06172 when no autobackup has ever been taken', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('NOMOUNT'));
    s.connect();
    s.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    s.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const r = s.processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(r.ok).toBe(false);
    if (r.ok === false) {
      expect(r.error.message).toContain('RMAN-06172');
      expect(r.error.message).toMatch(/no autobackup found/i);
    }
  });

  it('succeeds when instance is NOMOUNT and emits the canonical recipe', () => {
    const catalog = DeviceCatalogRegistry.get('nomount-recipe');
    seedAutobackup(catalog);
    const s = new RmanSession(new RmanSessionOptionsBuilder().withCatalog(catalog).build(), ctx('NOMOUNT'));
    s.connect();
    s.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    s.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const r = s.processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(r.ok).toBe(true);
    if (r.ok) {
      const txt = r.value.join('\n');
      expect(txt).toMatch(/Starting restore at /);
      expect(txt).toMatch(/AUTOBACKUP/i);
      expect(txt).toMatch(/control file restore from AUTOBACKUP complete/i);
      expect(txt).toMatch(/Finished restore at /);
    }
  });

  it('succeeds when NOMOUNT', () => {
    const catalog = DeviceCatalogRegistry.get('mount-recipe');
    seedAutobackup(catalog);
    const s = new RmanSession(new RmanSessionOptionsBuilder().withCatalog(catalog).build(), ctx('NOMOUNT'));
    s.connect();
    s.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    s.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const r = s.processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(r.ok).toBe(true);
  });

  it("RESTORE CONTROLFILE FROM '<path>' accepts an existing piece", () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('NOMOUNT'));
    s.connect();
    const r = s.processLine("RESTORE CONTROLFILE FROM '/u01/backup/cf_001.bkp'");
    expect(r.ok).toBe(true);
  });

  it("RESTORE CONTROLFILE FROM '<missing>' returns RMAN-06172", () => {
    // Override fileExists to return false
    const c: IRmanOracleContext = {
      ...ctx('NOMOUNT'),
      vfs: { ...ctx('NOMOUNT').vfs, fileExists: () => false },
    } as IRmanOracleContext;
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), c);
    s.connect();
    const r = s.processLine("RESTORE CONTROLFILE FROM '/missing/cf.bkp'");
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error.message).toContain('RMAN-06172');
  });

  it('RESTORE SPFILE TO ... FROM AUTOBACKUP works in NOMOUNT (without TO the real RMAN answers RMAN-06564)', () => {
    const catalog = DeviceCatalogRegistry.get('spfile-recipe');
    seedAutobackup(catalog);
    const s = new RmanSession(new RmanSessionOptionsBuilder().withCatalog(catalog).build(), ctx('NOMOUNT'));
    s.connect();
    s.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    s.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const r = s.processLine("RESTORE SPFILE TO '/tmp/spfile.ora' FROM AUTOBACKUP");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.join('\n')).toMatch(/SPFILE restore from AUTOBACKUP complete/i);
  });

  it('RESTORE SPFILE TO ... FROM AUTOBACKUP also fails with RMAN-06172 without one', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx('NOMOUNT'));
    s.connect();
    s.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    s.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const r = s.processLine("RESTORE SPFILE TO '/tmp/spfile.ora' FROM AUTOBACKUP");
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error.message).toContain('RMAN-06172');
  });
});

describe('Canonical DR recipe — RESTORE CF + RESTORE DB + RECOVER', () => {
  beforeEach(() => { BackupKey._reset(); DeviceCatalogRegistry._reset(); written.clear(); });

  it('the full DR recipe runs end-to-end', () => {
    const sharedCatalog = DeviceCatalogRegistry.get('dr-srv');

    // Phase 1 — OPEN, prendre un backup
    const sBackup = new RmanSession(
      new RmanSessionOptionsBuilder().withCatalog(sharedCatalog).build(),
      ctx('OPEN'),
    );
    sBackup.connect();
    sBackup.processLine('CONFIGURE CONTROLFILE AUTOBACKUP ON');
    sBackup.processLine("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    sBackup.processLine('BACKUP DATABASE');
    sBackup.dispose();

    // Phase 2 — sinistre, instance en NOMOUNT, restore CF
    const sRestore = new RmanSession(
      new RmanSessionOptionsBuilder().withCatalog(sharedCatalog).build(),
      ctx('NOMOUNT'),
    );
    sRestore.connect();
    sRestore.processLine(`SET DBID ${DbId.DEFAULT.value}`);
    sRestore.processLine("SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/u01/backup/%F'");
    const rCf = sRestore.processLine('RESTORE CONTROLFILE FROM AUTOBACKUP');
    expect(rCf.ok).toBe(true);
    sRestore.dispose();

    // Phase 3 — passage en MOUNT, restore + recover
    const sFinish = new RmanSession(
      new RmanSessionOptionsBuilder().withCatalog(sharedCatalog).build(),
      ctx('MOUNT'),
    );
    sFinish.connect();
    const types: string[] = [];
    sFinish.events$.subscribe(e => types.push(e.type));
    sFinish.processLine('RESTORE DATABASE');
    sFinish.processLine('RECOVER DATABASE');
    expect(types).toContain('RESTORE_DATAFILE_COMPLETED');
    expect(types).toContain('RECOVER_COMPLETED');
    sFinish.dispose();
  });
});

/*
 * Sonde — RESTORE ARCHIVELOG, offert par la completion RMAN et donc execute : un log archive supprime du disque revient depuis
 * la piece qui le contient. Avant le correctif : 3 cas sur 3 tombent (« RMAN-00558 » : la commande n'existait pas).
 * Temoin : le meme laboratoire sans suppression ne restaure rien et ne produit aucune erreur.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ReactiveRmanSubShell, BackupKey, DbId, ok, type IRmanOracleContext } from '@/terminal/subshells/rman';

const LOGS = ['/u01/arch/arch_1_42.arc', '/u01/arch/arch_1_43.arc'];

function lab() {
  const files = new Map<string, Uint8Array>(LOGS.map((path) => [path, new TextEncoder().encode(`redo of ${path}`)]));
  const ctx = {
    dbId: DbId.DEFAULT, dbName: 'ORCL',
    vfs: {
      writeFile: (path: string, data: Uint8Array) => { files.set(path, data); return ok(undefined); },
      readFile: (path: string) => ok(files.get(path) ?? new Uint8Array(0)),
      fileExists: (path: string) => files.has(path),
      deleteFile: (path: string) => { files.delete(path); return ok(undefined); },
      availableBytes: () => 1e10,
    },
    getDatafiles: () => [{ fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf', sizeBytes: 1_048_576, tablespace: 'SYSTEM' }],
    getSpfileParam: () => undefined,
    getInstanceState: () => 'OPEN',
    getArchivelogPaths: () => LOGS,
  } as unknown as IRmanOracleContext;
  const { subShell } = ReactiveRmanSubShell.fromContext(['target', '/'], ctx);
  subShell.processLine('BACKUP ARCHIVELOG ALL;');
  return { shell: subShell, files };
}

describe('RESTORE ARCHIVELOG', () => {
  beforeEach(() => BackupKey._reset());

  it('puts a deleted archived log back from its backup piece', () => {
    const { shell, files } = lab();
    files.delete(LOGS[0]);
    const out = shell.processLine('RESTORE ARCHIVELOG ALL;').output.join('\n');
    expect(files.has(LOGS[0])).toBe(true);
    expect(out).toMatch(/sequence=42/);
    expect(out).not.toMatch(/RMAN-0[0-9]{4}/);
  });
  it('FROM SEQUENCE leaves the earlier logs alone', () => {
    const { shell, files } = lab();
    LOGS.forEach((path) => files.delete(path));
    shell.processLine('RESTORE ARCHIVELOG FROM SEQUENCE 43;');
    expect(files.has(LOGS[1])).toBe(true);
    expect(files.has(LOGS[0])).toBe(false);
  });
  it('witness: nothing missing, nothing restored, no error', () => {
    const { shell } = lab();
    const out = shell.processLine('RESTORE ARCHIVELOG ALL;').output.join('\n');
    expect(out).not.toMatch(/RMAN-0[0-9]{4}/);
    expect(out).not.toMatch(/restoring archived log\narchived log/);
  });
});

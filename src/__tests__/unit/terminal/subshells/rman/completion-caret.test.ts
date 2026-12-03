/*
 * Sonde — le texte qui suit le curseur compte aussi pour RMAN et pour PowerShell : on complete ce qui precede le curseur et
 * accepter remplace jusqu'a la fin du mot qui le contient. Avant le correctif : 3 cas sur 3 tombent (completionEnd absent,
 * la ligne entiere lue comme si le curseur etait en fin). Temoin : sans curseur, la fin de ligne reste la fin du remplacement.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ReactiveRmanSubShell, BackupKey, DbId, ok, type IRmanOracleContext } from '@/terminal/subshells/rman';

const ctx = {
  dbId: DbId.DEFAULT, dbName: 'ORCL',
  vfs: { writeFile: () => ok(undefined), readFile: () => ok(new Uint8Array(0)), fileExists: () => true, deleteFile: () => ok(undefined), availableBytes: () => 1e10 },
  getDatafiles: () => [{ fileNo: 1, path: '/u01/system01.dbf', sizeBytes: 1_048_576, tablespace: 'SYSTEM' }],
  getSpfileParam: () => undefined,
} as unknown as IRmanOracleContext;

const open = () => ReactiveRmanSubShell.fromContext(['target', '/'], ctx).subShell;

describe('RMAN caret-aware completion', () => {
  beforeEach(() => BackupKey._reset());

  it('completes what precedes the caret and ignores what follows', () => {
    const line = 'BACKUP DATAB RESTORE';
    const items = open().getCompletionItems(line, 12).map((item) => item.text);
    expect(items).toContain('DATABASE');
  });
  it('the replaced range reaches the end of the word under the caret', () => {
    const shell = open();
    const line = 'BACKUP DATAXXX FORMAT x';
    expect(shell.completionStart(line, 11)).toBe(7);
    expect(shell.completionEnd(line, 11)).toBe(14);
  });
  it('witness: without a cursor the end of the line is the end of the replacement', () => {
    const shell = open();
    expect(shell.completionEnd('BACKUP DATA')).toBe(11);
  });
});

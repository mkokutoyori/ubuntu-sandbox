/*
 * Sonde de recette — exigences d'autocompletion RMAN (commandes principales, completion contextuelle, completion des parametres et de
 * leurs valeurs, aide sur les formats). Redigee AVANT l'implementation (TDD) : les cas qui echouent a la premiere execution designent
 * ce qu'il reste a construire.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { RmanCommandDispatcher } from '@/terminal/subshells/rman/commands/RmanCommandDispatcher';
import { RMAN_TEMPLATES } from '@/terminal/subshells/rman/completion/RmanGrammar';
import { BackupKey } from '@/terminal/subshells/rman/values/BackupKey';
import { ok } from '@/terminal/subshells/rman/core/Result';
import { DbId } from '@/terminal/subshells/rman/values/DbId';
import type { IRmanOracleContext } from '@/terminal/subshells/rman/integration/IRmanOracleContext';
import { parseGrammarTemplate, type GrammarItem } from '@/terminal/completion';
import { buildRmanLab } from '../../../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

function ctx(): IRmanOracleContext {
  return {
    dbId: DbId.DEFAULT,
    dbName: 'ORCL',
    vfs: {
      writeFile: () => ok(undefined),
      readFile: () => ok(new Uint8Array(0)),
      fileExists: () => true,
      deleteFile: () => ok(undefined),
      availableBytes: () => 1e10,
    },
    getDatafiles: () => [
      { fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf', sizeBytes: 838_860_800, tablespace: 'SYSTEM' },
      { fileNo: 2, path: '/u01/oradata/ORCL/sysaux01.dbf', sizeBytes: 576_716_800, tablespace: 'SYSAUX' },
      { fileNo: 4, path: '/u01/oradata/ORCL/users01.dbf', sizeBytes: 5_242_880, tablespace: 'USERS' },
    ],
    getSpfileParam: () => undefined,
  };
}

const open = () => ReactiveRmanSubShell.fromContext(['target', '/'], ctx()).subShell;
const at = (shell: ReactiveRmanSubShell, line: string): string[] => shell.getCompletions(line);


describe('RMAN requirements', () => {
  beforeEach(() => BackupKey._reset());

  it('A. every principal command is offered at the prompt', () => {
    const found = at(open(), '');
    for (const word of ['CONNECT', 'EXIT', 'BACKUP', 'RESTORE', 'RECOVER', 'CROSSCHECK', 'DELETE', 'CHANGE', 'LIST', 'REPORT', 'SHOW', 'CONFIGURE', 'VALIDATE', 'RUN', 'EXECUTE']) {
      expect(found).toContain(word);
    }
  });
  it('A. compound commands are completed word by word', () => {
    const shell = open();
    expect(at(shell, 'BACKUP ')).toEqual(expect.arrayContaining(['DATABASE', 'ARCHIVELOG']));
    expect(at(shell, 'SHOW ')).toContain('ALL');
    expect(at(shell, 'RESTORE DATABASE ')).toContain('VALIDATE');
    expect(at(shell, 'EXECUTE ')).toContain('SCRIPT');
  });
  it('B. BACKUP offers DATABASE, TABLESPACE, DATAFILE, ARCHIVELOG, CURRENT CONTROLFILE and SPFILE', () => {
    expect(at(open(), 'BACKUP ')).toEqual(expect.arrayContaining(['DATABASE', 'TABLESPACE', 'DATAFILE', 'ARCHIVELOG', 'CURRENT', 'SPFILE']));
    expect(at(open(), 'BACKUP CURRENT ')).toEqual(['CONTROLFILE']);
  });
  it('B. RESTORE offers DATABASE, TABLESPACE, DATAFILE, CONTROLFILE, SPFILE and ARCHIVELOG', () => {
    expect(at(open(), 'RESTORE ')).toEqual(expect.arrayContaining(['DATABASE', 'TABLESPACE', 'DATAFILE', 'CONTROLFILE', 'SPFILE', 'ARCHIVELOG']));
  });
  it('B. CONFIGURE offers RETENTION POLICY, DEFAULT DEVICE TYPE, DEVICE TYPE, CHANNEL and CONTROLFILE AUTOBACKUP', () => {
    const found = at(open(), 'CONFIGURE ');
    expect(found).toEqual(expect.arrayContaining(['RETENTION', 'DEFAULT', 'DEVICE', 'CHANNEL', 'CONTROLFILE']));
    expect(at(open(), 'CONFIGURE RETENTION ')).toEqual(['POLICY']);
    expect(at(open(), 'CONFIGURE CONTROLFILE ')).toEqual(['AUTOBACKUP']);
  });
  it('C. CONFIGURE RETENTION POLICY TO offers REDUNDANCY and RECOVERY WINDOW OF', () => {
    const found = at(open(), 'CONFIGURE RETENTION POLICY TO ');
    expect(found).toEqual(expect.arrayContaining(['REDUNDANCY', 'RECOVERY']));
    expect(at(open(), 'CONFIGURE RETENTION POLICY TO RECOVERY ')).toEqual(['WINDOW']);
    expect(at(open(), 'CONFIGURE RETENTION POLICY TO RECOVERY WINDOW ')).toEqual(['OF']);
  });
  it('C. the popup carries a description for the commands it offers', () => {
    const items = open().getCompletionItems('CONFIGURE RETENTION POLICY TO ');
    expect(items.find((item) => item.text === 'REDUNDANCY')?.detail ?? '').not.toBe('keyword');
    expect(items.find((item) => item.text === 'RECOVERY')?.documentation ?? items.find((item) => item.text === 'RECOVERY')?.detail ?? '').not.toBe('');
  });
  it('C. BACKUP DATABASE FORMAT explains the substitution variables', () => {
    const items = open().getCompletionItems('BACKUP DATABASE FORMAT ');
    const texts = items.map((item) => item.text);
    expect(texts).toEqual(expect.arrayContaining(['%U', '%d', '%T', '%s', '%p', '%t']));
    expect(items.find((item) => item.text === '%U')?.documentation ?? items.find((item) => item.text === '%U')?.detail ?? '').toMatch(/unique/i);
  });
  it('C. the format variables complete inside a quoted format', () => {
    const items = open().getCompletionItems("BACKUP DATABASE FORMAT '/u01/backup/db_%");
    expect(items.map((item) => item.text)).toEqual(expect.arrayContaining(['%U', '%T']));
  });
  it('C. DEVICE TYPE offers DISK and SBT', () => {
    expect(at(open(), 'CONFIGURE DEFAULT DEVICE TYPE TO ')).toEqual(expect.arrayContaining(['DISK', 'SBT']));
  });
  it('C. RESTORE VALIDATE and BACKUP VALIDATE are reachable', () => {
    expect(at(open(), 'RESTORE DATABASE ')).toEqual(expect.arrayContaining(['VALIDATE', 'PREVIEW']));
    expect(at(open(), 'VALIDATE ')).toEqual(expect.arrayContaining(['DATABASE', 'BACKUPSET']));
  });
});

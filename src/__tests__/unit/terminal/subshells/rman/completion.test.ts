/*
 * La completion de RMAN lit l'automate de grammaire appris sur Oracle 19.3 (grammar/rmanGrammarTable.ts), celui qui refuse aussi les commandes :
 * un mot n'est propose que si la vraie machine l'accepte a cette place. Auparavant 80 phrases modeles ecrites a la main repondaient a cote ;
 * 157 des 716 phrases qu'elles engendraient etaient refusees par la 19.3 (BACKUP DATABASE COMPRESSED, RECOVER ... UNTIL CANCEL, HELP, ...).
 * Les mots que la grammaire accepte mais que la Backup and Recovery Reference 19c ne nomme pas (hors liste des mots reserves) ne sont pas proposes.
 * Les valeurs sont VIVANTES : etiquettes et cles lues dans le depot, tablespaces et fichiers dans la base, scripts dans le catalogue.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { BackupKey } from '@/terminal/subshells/rman/values/BackupKey';
import { ok } from '@/terminal/subshells/rman/core/Result';
import { DbId } from '@/terminal/subshells/rman/values/DbId';
import type { IRmanOracleContext } from '@/terminal/subshells/rman/integration/IRmanOracleContext';
import corpus from '../../../network-v2/rman-grammar-19c-corpus.json';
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

describe('RMAN completion', () => {
  beforeEach(() => BackupKey._reset());

  it('proposes the RMAN commands at an empty prompt', () => {
    const candidates = at(open(), '');
    for (const word of ['BACKUP', 'RESTORE', 'RECOVER', 'LIST', 'REPORT', 'DELETE', 'CROSSCHECK', 'CONFIGURE', 'SHOW', 'RUN', 'EXIT']) {
      expect(candidates).toContain(word);
    }
  });

  it('completes a unique prefix and tells where the word starts', () => {
    const shell = open();
    expect(at(shell, 'crossc')).toEqual(['CROSSCHECK']);
    expect(shell.completionStart('BACKUP DATA')).toBe(7);
  });

  it('offers the units after BACKUP, with the options that follow a unit', () => {
    const shell = open();
    expect(at(shell, 'BACKUP ')).toEqual(expect.arrayContaining(['DATABASE', 'TABLESPACE', 'DATAFILE', 'ARCHIVELOG', 'INCREMENTAL', 'CURRENT', 'AS', 'VALIDATE']));
    expect(at(shell, 'BACKUP DATABASE ')).toEqual(expect.arrayContaining(['PLUS', 'TAG', 'FORMAT', 'KEEP', 'INCLUDE']));
  });

  it('fills tablespaces and datafile numbers from the Oracle context', () => {
    const shell = open();
    expect(at(shell, 'BACKUP TABLESPACE ')).toEqual(['SYSTEM', 'SYSAUX', 'USERS', 'ROOT']);
    expect(at(shell, 'RESTORE TABLESPACE SYS')).toEqual(['SYSTEM', 'SYSAUX']);
    expect(at(shell, 'RESTORE DATAFILE ')).toEqual(['1', '2', '4']);
  });

  it('fills tags and backup set keys from the catalog once backups exist', () => {
    const shell = open();
    expect(at(shell, 'DELETE BACKUPSET ').filter((text) => /\d/.test(text))).toEqual([]);
    shell.processLine('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    shell.processLine("BACKUP DATABASE TAG 'WEEKLY';");
    shell.processLine("BACKUP TABLESPACE USERS TAG 'DAILY';");
    expect(at(shell, 'DELETE BACKUP TAG ')).toEqual(["'WEEKLY'", "'DAILY'"]);
    expect(at(shell, "RESTORE DATABASE FROM TAG 'W")).toEqual(["'WEEKLY'"]);
    expect(at(shell, 'CHANGE BACKUPSET ').filter((text) => /\d/.test(text)).length).toBe(3);
    expect(at(shell, 'CHANGE BACKUPSET 1 ')).toEqual(expect.arrayContaining(['AVAILABLE', 'UNAVAILABLE', 'CROSSCHECK', 'DELETE', 'UNCATALOG', 'VALIDATE']));
  });

  it('follows CONFIGURE down to its fixed value lists', () => {
    const shell = open();
    expect(at(shell, 'CONFIGURE RETENTION POLICY TO ')).toEqual(['REDUNDANCY', 'RECOVERY', 'NONE']);
    expect(at(shell, 'CONFIGURE ENCRYPTION ALGORITHM ')).toEqual(["'AES128'", "'AES192'", "'AES256'", 'CLEAR']);
    expect(at(shell, 'CONFIGURE DEVICE TYPE ')).toEqual(['DISK', 'SBT']);
  });

  it('offers no word that RMAN 19.3 does not list at the same place, on every refusal of the captured corpus', () => {
    const shell = open();
    const endsAPhraseOrIsAcceptedUnlisted = /(?:until restore|from service|from preplugin|skip readonly|delete from|flashback table|using copy)$/i;
    let offeredWords = 0;
    const wrong = (corpus.refusals as [string, string, number, number, string?][])
      .filter(([, found, expected]) => found === '}' && expected >= 0)
      .flatMap(([statement, , expected]) => {
        const listed = corpus.expected[expected].split(', ').map((word) => word.replace(/ /g, ''));
        const offered = shell.getCompletionItems(`${statement} `).filter((item) => /^[A-Z_]+$/.test(item.text) && !['SBT', 'USERS', 'SYSTEM', 'SYSAUX'].includes(item.text));
        offeredWords += offered.length;
        return offered
          .filter(({ text }) => !listed.some((word) => word.includes(text.toLowerCase())) && !endsAPhraseOrIsAcceptedUnlisted.test(`${statement} ${text}`))
          .map(({ text }) => `${statement} ${text}`);
      });
    expect(offeredWords).toBeGreaterThan(5000);
    expect(wrong).toEqual([]);
  });

  it.each([
    ['BACKUP DATABASE ', 'COMPRESSED'], ['BACKUP DATABASE ', 'MAXPIECESIZE'], ['RECOVER DATABASE UNTIL ', 'CANCEL'], ['STARTUP ', 'OPEN'],
    ['', 'HELP'], ['', 'EXECUTE'], ['LIST ', 'RAFTLOG'],
  ])('after "%s", %s is not offered: 19.3 refuses it there, or its reference does not name it', (typed, word) => {
    expect(at(open(), typed)).not.toContain(word);
  });

  it('completes the second word of a phrase that the lexer reads as one', () => {
    expect(at(open(), 'BACKUP DATABASE SKIP ')).toEqual(expect.arrayContaining(['OFFLINE', 'READONLY', 'INACCESSIBLE']));
  });

  it('follows the grammar of a block inside RUN', () => {
    const shell = open();
    expect(at(shell, 'RUN { SET UNTIL ')).toEqual(expect.arrayContaining(['SCN', 'SEQUENCE', 'TIME']));
    expect(at(shell, 'RUN { SWITCH ')).toContain('DATAFILE');
    shell.processLine('RUN {');
    expect(at(shell, 'EXECUTE ')).toContain('SCRIPT');
    expect(at(shell, '')).not.toContain('CONNECT');
  });

  it('TEMOIN — without a recovery catalog nothing is invented for a value slot', () => {
    const { subShell } = ReactiveRmanSubShell.fromContext([], ctx());
    expect(at(subShell, 'BACKUP DATABASE TAG ').filter((text) => text.startsWith("'"))).toEqual([]);
    expect(at(subShell, 'SET DBID ')).toEqual([]);
  });
});

describe('RMAN completion — stored scripts need a recovery catalog', () => {
  it('offers the names of the local and global scripts the recovery catalog holds', async () => {
    resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
    const lab = await buildRmanLab();
    lab.sql(lab.prod, 'SELECT 1 FROM dual;');
    lab.sql(lab.dr, 'CREATE USER rman IDENTIFIED BY rman QUOTA UNLIMITED ON users;');
    lab.sql(lab.dr, 'GRANT RECOVERY_CATALOG_OWNER TO rman;');
    lab.sql(lab.dr, 'GRANT CONNECT, RESOURCE TO rman;');
    const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
    expect(at(subShell, 'RUN { EXECUTE SCRIPT ')).toEqual([]);
    subShell.processLine(`CONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL`);
    subShell.processLine('CREATE CATALOG;');
    subShell.processLine('REGISTER DATABASE;');
    subShell.processLine('CREATE SCRIPT nightly { BACKUP DATABASE; }');
    subShell.processLine('CREATE GLOBAL SCRIPT weekly { BACKUP DATABASE; }');
    expect(at(subShell, 'RUN { EXECUTE SCRIPT ')).toEqual(['nightly', 'weekly']);
    expect(at(subShell, 'RUN { EXECUTE GLOBAL SCRIPT we')).toEqual(['weekly']);
  }, 60_000);
});

describe('RMAN completion items carry what they are', () => {
  it('describes tablespaces and keeps keywords as keywords', () => {
    const shell = open();
    const tablespace = shell.getCompletionItems('BACKUP TABLESPACE ').find((item) => item.text === 'USERS');
    expect(tablespace).toMatchObject({ kind: 'tablespace', detail: 'tablespace' });
    expect(shell.getCompletionItems('BACK').find((item) => item.text === 'BACKUP')?.kind).toBe('keyword');
  });
});

describe('RMAN completion never throws', () => {
  it('fuzz', () => {
    const shell = open();
    const words = ['BACKUP', 'DATABASE', 'TABLESPACE', 'USERS', 'RESTORE', 'LIST', 'REPORT', 'CONFIGURE', '(', ')', "'", ';', '', '  ', 'FORMAT', '%U', 'TAG', 'x', 'RUN', '{', '}'];
    let seed = 99;
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
    for (let i = 0; i < 800; i++) {
      let line = '';
      for (let j = 0; j < 1 + (rand() % 8); j++) line += words[rand() % words.length] + (rand() % 4 === 0 ? '' : ' ');
      expect(() => shell.getCompletionItems(line), JSON.stringify(line)).not.toThrow();
      expect(() => shell.getCompletions(line), JSON.stringify(line)).not.toThrow();
      const start = shell.completionStart(line);
      if (start !== null) expect(start, JSON.stringify(line)).toBeLessThanOrEqual(line.length);
    }
  });
  it('items and candidates agree', () => {
    const shell = open();
    for (const line of ['', 'B', 'BACKUP ', 'BACKUP TABLESPACE ', 'LIST ', 'RESTORE DATABASE ']) {
      expect(shell.getCompletionItems(line).map((item) => item.text)).toEqual(shell.getCompletions(line));
    }
  });
});

/*
 * Sonde — la completion de RMAN. RMAN n'avait aucune completion : Tab ne proposait rien.
 * Source du vocabulaire : le repartiteur de commandes de la session (RmanCommandDispatcher) et ce que ses commandes lisent
 * (BackupCommand, RestoreCommand, RecoverCommand, ConfigureCommand, DuplicateCommand, ReportCommand, RmanSpool) ; la grammaire est
 * dans rman/completion/RmanGrammar.ts. Les valeurs sont VIVANTES : etiquettes et cles des jeux de sauvegarde lus dans le catalogue,
 * tablespaces et numeros de fichiers lus dans le contexte Oracle, scripts memorises.
 *
 * Coherence : « tout mot propose doit s'executer » — le cas de couverture deroule CHAQUE phrase modele (chaque choix, chaque clause
 * facultative incluse ou non, valeurs d'exemple dans les emplacements) et verifie que le repartiteur la reconnait. Il ne verifie PAS
 * que la commande reussit (une sauvegarde sans catalogue connecte echoue) : il verifie que la phrase proposee n'est jamais « unknown command ».
 * Les commandes que la SESSION traite avant le repartiteur (RUN, EXIT, QUIT, CONNECT, SPOOL, CREATE/REPLACE SCRIPT) sont verifiees a part.
 *
 * Discrimine par `git stash push -u -- src/terminal` : les 10 cas tombent avant (le fichier ne se charge meme pas : RmanGrammar n'existe pas) ; le TEMOIN « sans catalogue
 * aucune valeur n'est inventee » ne discrimine donc que par la structure, il prouve qu'un emplacement sans valeur reste vide une fois la completion presente.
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

const SAMPLES: Readonly<Record<string, string>> = {
  tablespace: 'USERS', datafile: '4', tag: 'T1', backupset: '1', number: '2', scn: '1000', size: '10M',
  time: '2024-01-01 00:00:00', file: '/tmp/x', format: '/tmp/%U', command: 'ls', statement: 'select 1 from dual',
  name: 'c1', database: 'ORCL', user: 'scott', script: 'S1', comment: 'nightly', algorithm: 'AES256', compression: 'LOW', connect_string: '/',
};

function expand(items: readonly GrammarItem[]): string[][] {
  let sentences: string[][] = [[]];
  for (const item of items) {
    const variants: string[][] = (() => {
      switch (item.kind) {
        case 'word': return [[item.spellings[0]]];
        case 'slot': {
          const sample = SAMPLES[item.name] ?? 'x';
          return [[item.quoted ? `'${sample}'` : sample]];
        }
        case 'optional': case 'repeat': return [[], ...expand(item.sequence)];
        case 'choice': return item.alternatives.flatMap((alternative) => expand(alternative));
      }
    })();
    sentences = sentences.flatMap((head) => variants.map((tail) => [...head, ...tail]));
    if (sentences.length > 400) sentences = sentences.filter((_, index) => index % Math.ceil(sentences.length / 400) === 0);
  }
  return sentences;
}

const SESSION_LEVEL = /^(RUN|EXIT|QUIT|CONNECT|SPOOL|CREATE (GLOBAL )?SCRIPT|REPLACE (GLOBAL )?SCRIPT)\b/i;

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
    expect(at(shell, 'BACKUP DATABASE ')).toEqual(expect.arrayContaining(['PLUS', 'TAG', 'FORMAT', 'KEEP', 'COMPRESSED']));
  });

  it('fills tablespaces and datafile numbers from the Oracle context', () => {
    const shell = open();
    expect(at(shell, 'BACKUP TABLESPACE ')).toEqual(['SYSTEM', 'SYSAUX', 'USERS']);
    expect(at(shell, 'RESTORE TABLESPACE SYS')).toEqual(['SYSTEM', 'SYSAUX']);
    expect(at(shell, 'RESTORE DATAFILE ')).toEqual(['1', '2', '4']);
  });

  it('fills tags and backup set keys from the catalog once backups exist', () => {
    const shell = open();
    expect(at(shell, 'DELETE BACKUPSET ')).toEqual([]);
    shell.processLine('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    shell.processLine("BACKUP DATABASE TAG 'WEEKLY';");
    shell.processLine("BACKUP TABLESPACE USERS TAG 'DAILY';");
    expect(at(shell, 'DELETE BACKUP TAG ')).toEqual(["'WEEKLY'", "'DAILY'"]);
    expect(at(shell, "RESTORE DATABASE FROM TAG 'W")).toEqual(["'WEEKLY'"]);
    expect(at(shell, 'CHANGE BACKUPSET ').length).toBe(3);
    expect(at(shell, 'CHANGE BACKUPSET 1 ')).toEqual(['AVAILABLE', 'UNAVAILABLE']);
  });

  it('follows CONFIGURE down to its fixed value lists', () => {
    const shell = open();
    expect(at(shell, 'CONFIGURE RETENTION POLICY TO ')).toEqual(['REDUNDANCY', 'RECOVERY', 'NONE']);
    expect(at(shell, 'CONFIGURE ENCRYPTION ALGORITHM ')).toEqual(["'AES128'", "'AES192'", "'AES256'"]);
    expect(at(shell, 'CONFIGURE DEVICE TYPE ')).toEqual(['DISK', 'SBT']);
  });

  it('reports a finished sentence as complete and an unfinished one as not', () => {
    const complete = (line: string): boolean => {
      const { subShell } = ReactiveRmanSubShell.fromContext([], ctx());
      return (subShell as unknown as { _completer: { isComplete(line: string): boolean } })._completer.isComplete(line);
    };
    expect(complete('BACKUP DATABASE')).toBe(true);
    expect(complete('BACKUP DATABASE TAG')).toBe(false);
    expect(complete('LIST BACKUP SUMMARY')).toBe(true);
  });

  it('every sentence the grammar can produce is recognised by the command dispatcher', () => {
    const dispatcher = new RmanCommandDispatcher();
    const rejected: string[] = [];
    let checked = 0;
    for (const template of RMAN_TEMPLATES) {
      for (const words of expand(parseGrammarTemplate(template))) {
        const sentence = words.join(' ');
        if (SESSION_LEVEL.test(sentence)) continue;
        checked++;
        if (!dispatcher.recognizes(sentence)) rejected.push(sentence);
      }
    }
    expect(checked).toBeGreaterThan(200);
    expect(rejected).toEqual([]);
  });

  it('TEMOIN — without a recovery catalog nothing is invented for a value slot', () => {
    const { subShell } = ReactiveRmanSubShell.fromContext([], ctx());
    expect(at(subShell, 'BACKUP DATABASE TAG ')).toEqual([]);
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
    expect(at(subShell, 'EXECUTE SCRIPT ')).toEqual([]);
    subShell.processLine(`CONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL`);
    subShell.processLine('CREATE CATALOG;');
    subShell.processLine('REGISTER DATABASE;');
    subShell.processLine('CREATE SCRIPT nightly { BACKUP DATABASE; }');
    subShell.processLine('CREATE GLOBAL SCRIPT weekly { BACKUP DATABASE; }');
    expect(at(subShell, 'EXECUTE SCRIPT ')).toEqual(['nightly', 'weekly']);
    expect(at(subShell, 'EXECUTE GLOBAL SCRIPT we')).toEqual(['weekly']);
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

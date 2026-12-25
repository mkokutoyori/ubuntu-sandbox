/*
 * Mesure sur une 19.3 (conteneur, SYS puis un compte qui n'a que CREATE SESSION) :
 * - DICTIONARY liste USER_/ALL_/DBA_ et les synonymes V$/GV$ avec les commentaires d'Oracle ; le simulateur ne listait que ses vues DBA_/V$ sous des commentaires a lui ;
 * - le compte ordinaire y voit USER_ et ALL_, aucune DBA_, et les seules V$ ouvertes a PUBLIC.
 * Une base rouverte depuis une topologie exportee gardait une session SYS inactive par instruction rejouee.
 * Sans le correctif : 3 des 4 cas tombent. Passe des deux cotes : le TEMOIN (l'objet rejoue est bien la).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { captureOracleDelta, restoreOracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';

beforeEach(() => resetAllOracleInstances());

function rowsOf(db: OracleDatabase, sql: string): unknown[][] {
  const { executor, sid } = db.connectAsSysdba();
  try {
    return db.executeSql(executor, sql).rows;
  } finally {
    db.disconnect(sid);
  }
}

describe('DICTIONARY, comme la 19.3', () => {
  it('names the three families of a view with the comments Oracle gives them', () => {
    expect(rowsOf(getOracleDatabase('dict-1'), "SELECT table_name, comments FROM dictionary WHERE table_name IN ('USER_TABLES','ALL_TABLES','DBA_TABLES','V$SESSION') ORDER BY 1")).toEqual([
      ['ALL_TABLES', 'Description of relational tables accessible to the user'],
      ['DBA_TABLES', 'Description of all relational tables in the database'],
      ['USER_TABLES', "Description of the user's own relational tables"],
      ['V$SESSION', 'Synonym for V_$SESSION'],
    ]);
  });

  it('hides from an ordinary account the DBA_ views and the V$ views PUBLIC may not read', () => {
    const db = getOracleDatabase('dict-2');
    rowsOf(db, 'CREATE USER zdic IDENTIFIED BY "Zdic#2026"');
    rowsOf(db, 'GRANT CREATE SESSION TO zdic');
    const { executor } = db.connect('ZDIC', 'Zdic#2026');
    const seen = db.executeSql(executor, 'SELECT table_name FROM dictionary').rows.map((row) => String(row[0]));
    expect(seen).toContain('USER_TABLES');
    expect(seen).toContain('V$VERSION');
    expect(seen.filter((name) => name.startsWith('DBA_') || name === 'V$SESSION')).toEqual([]);
  });
});

describe('une base rouverte', () => {
  function reopened(): OracleDatabase {
    const live = getOracleDatabase('live');
    for (const sequence of ['s1', 's2', 's3']) rowsOf(live, `CREATE SEQUENCE scott.${sequence}`);
    const state = captureOracleDelta(live, getOracleDatabase('factory'));
    const target = getOracleDatabase('target');
    restoreOracleDelta(target, state!);
    return target;
  }

  it('TEMOIN: carries the objects that were replayed', () => {
    expect(rowsOf(reopened(), "SELECT COUNT(*) FROM dba_sequences WHERE sequence_owner = 'SCOTT'")).toEqual([[3]]);
  });

  it('keeps no session of the replay', () => {
    expect(rowsOf(reopened(), "SELECT status FROM v$session WHERE username = 'SYS'")).toEqual([['ACTIVE']]);
  });
});

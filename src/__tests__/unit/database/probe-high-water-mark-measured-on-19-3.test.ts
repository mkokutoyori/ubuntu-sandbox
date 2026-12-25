/**
 * Marque des hautes eaux, mesuree sur une Oracle 19.3 reelle (docker) : 30000 lignes de 75 octets occupent 384 blocs ; un DELETE de 29000 lignes laisse 384 blocs et autant de
 * lectures logiques (375 sur la 19.3) ; SHRINK SPACE ramene le segment a 16 blocs et la lecture a une quinzaine de blocs ; MOVE tasse aussi la table.
 * Discrimination : 3 des 4 cas tombent avec les sources d'avant ; le TEMOIN (le DELETE ne rend aucun bloc) passe des deux cotes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;
const sql = async (...lines: string[]): Promise<string> => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const readsOfFullScan = async (): Promise<number> => Number(/(\d+)\s+consistent gets/.exec(await sql('SET AUTOTRACE TRACEONLY STATISTICS', 'SELECT COUNT(note) FROM agd.passages;'))?.[1]);
const blocks = async (): Promise<number> => Number(/n=(\d+)/.exec(await sql("SELECT 'n=' || blocks FROM dba_segments WHERE owner = 'AGD' AND segment_name = 'PASSAGES';"))?.[1]);

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await sql(
    'CREATE USER agd IDENTIFIED BY agd QUOTA UNLIMITED ON users;', 'CREATE TABLE agd.passages (passage_id NUMBER, note VARCHAR2(80)) TABLESPACE users;',
    "INSERT INTO agd.passages SELECT LEVEL, RPAD('passage', 67, '.') FROM dual CONNECT BY LEVEL <= 30000;", 'COMMIT;', 'DELETE FROM agd.passages WHERE passage_id > 1000;', 'COMMIT;',
  );
});

describe('the high water mark', () => {
  it('WITNESS: a DELETE gives no block back', async () => {
    expect(await blocks()).toBe(384);
  });

  it('a full scan still reads every block below the mark', async () => {
    expect(await readsOfFullScan()).toBeGreaterThan(300);
  });

  it('SHRINK SPACE lowers the mark, COMPACT alone does not', async () => {
    await sql('ALTER TABLE agd.passages ENABLE ROW MOVEMENT;', 'ALTER TABLE agd.passages SHRINK SPACE COMPACT;');
    expect(await blocks()).toBe(384);
    await sql('ALTER TABLE agd.passages SHRINK SPACE;');
    expect(await blocks()).toBe(16);
    expect(await readsOfFullScan()).toBeLessThan(20);
  });

  it('MOVE rebuilds a compact segment', async () => {
    await sql('ALTER TABLE agd.passages MOVE;');
    expect(await blocks()).toBe(16);
  });
});

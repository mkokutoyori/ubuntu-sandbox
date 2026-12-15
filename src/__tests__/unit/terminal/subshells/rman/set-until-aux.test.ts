/**
 * SET UNTIL / CONNECT AUXILIARY / RESYNC CATALOG (§7 — extras).
 *
 *   SET UNTIL TIME '<date>'        (PITR precursor inside RUN blocks)
 *   SET UNTIL SCN  <n>
 *
 *   CONNECT AUXILIARY /           (connexion locale, sans identifiant)
 *
 *   RESYNC CATALOG                (refuse tant qu'aucun catalogue n'est
 *                                  connecte, comme le vrai RMAN)
 *
 * Le cas RESYNC affirmait « is accepted as a no-op against the in-memory
 * catalog » : il epinglait en contrat le defaut que le lot du catalogue
 * distant a ferme. Il mesure desormais le refus.
 *
 * Le cas SET UNTIL TIME sauvegardait APRES l'instant vise : le RESTORE echouait faute de sauvegarde
 * assez ancienne et le RECOVER ne s'executait que parce que le bloc continuait apres une commande en
 * echec. RMAN 19.3 arrete le bloc a la premiere commande en echec (mesure sur 19.3.0.0.0) : la
 * sauvegarde est maintenant prise avant l'instant vise, sur l'horloge de la machine cible.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  RmanSession, RmanSessionOptionsBuilder, BackupKey, DbId, ok,
  type IRmanOracleContext, type RmanEvent,
} from '@/terminal/subshells/rman';

function makeCtx(clock?: { nowMs: number }): IRmanOracleContext {
  return {
    ...(clock !== undefined ? { hostNowMs: () => clock.nowMs } : {}),
    dbId: DbId.DEFAULT, dbName: 'ORCL',
    vfs: {
      writeFile: () => ok(undefined), readFile: () => ok(new Uint8Array(0)),
      fileExists: () => true, deleteFile: () => ok(undefined), availableBytes: () => 1e10,
    },
    getDatafiles: () => [
      { fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf', sizeBytes: 1_000, tablespace: 'SYSTEM' },
    ],
    getSpfileParam: () => undefined,
    getInstanceState: () => 'MOUNT',
    getArchivelogPaths: () => ['/u01/backup/arch/arch_1_1.arc'],
  } as unknown as IRmanOracleContext;
}

describe('SET UNTIL TIME / SCN inside a RUN block', () => {
  beforeEach(() => BackupKey._reset());

  it("SET UNTIL TIME '...' propagates into a subsequent RECOVER", () => {
    const clock = { nowMs: Date.parse('2025-06-01T08:00:00') };
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), makeCtx(clock));
    s.connect();
    s.processLine('BACKUP DATABASE');
    clock.nowMs = Date.parse('2026-01-15T08:00:00');
    const messages: string[] = [];
    s.events$.subscribe(e => {
      if (e.type === 'PROGRESS_UPDATED') messages.push((e as Extract<RmanEvent, { type: 'PROGRESS_UPDATED' }>).message);
    });
    const r = s.processLine(
      "RUN { SET UNTIL TIME '2025-12-31 23:59:00'; RESTORE DATABASE; RECOVER DATABASE; }",
    );
    expect(r.ok).toBe(true);
    expect(messages.some(m => /until time\s+2025-12-31/i.test(m))).toBe(true);
  });

  it('SET UNTIL SCN <n> propagates into a subsequent RECOVER', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), makeCtx());
    s.connect();
    s.processLine('BACKUP DATABASE');
    const recovered: number[] = [];
    s.events$.subscribe(e => {
      if (e.type === 'RECOVER_COMPLETED') recovered.push((e as Extract<RmanEvent, { type: 'RECOVER_COMPLETED' }>).toScn.value);
    });
    const r = s.processLine('RUN { SET UNTIL SCN 1900000; RESTORE DATABASE; RECOVER DATABASE; }');
    expect(r.ok).toBe(true);
    expect(recovered).toContain(1_900_000);
  });
});

describe('CONNECT AUXILIARY', () => {
  beforeEach(() => BackupKey._reset());

  it('is accepted as a no-op (in-memory aux is implicit)', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), makeCtx());
    s.connect();
    const r = s.processLine('CONNECT AUXILIARY /');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.join('\n')).toMatch(/auxiliary/i);
  });
});

describe('RESYNC CATALOG', () => {
  it('sans catalogue connecte, est refuse par RMAN-06171', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), makeCtx());
    s.connect();
    const r = s.processLine('RESYNC CATALOG');
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error.code).toBe('RMAN_06171');
  });
});

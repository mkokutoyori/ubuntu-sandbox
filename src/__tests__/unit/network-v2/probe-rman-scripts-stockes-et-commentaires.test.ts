/**
 * Les scripts stockes de RMAN (`CREATE|REPLACE|PRINT|EXECUTE|DELETE SCRIPT`, `LIST SCRIPT NAMES`) etaient de purs
 * decors : CREATE ne retenait rien, PRINT imprimait toujours `BACKUP DATABASE;`, EXECUTE affichait « completed » sans
 * rien lancer, LIST disait « no scripts stored » apres une creation, et le corps sur plusieurs lignes du tutoriel
 * (`CREATE SCRIPT x {` ... `}`) etait refuse (« unexpected } outside RUN block »). Par ailleurs une commande suivie d'un
 * commentaire (`LIST BACKUP SUMMARY;  # ...`) etait rejetee (RMAN-01009), RMAN ne reconnaissant le `#` qu'en debut de ligne.
 * Corrige : le corps est garde dans le catalogue de l'equipement (il survit a la session), PRINT le relit, EXECUTE le
 * rejoue comme un bloc RUN, LIST le nomme, DELETE l'efface ; un `#` hors guillemets coupe la ligne.
 * Mesure contre un vrai RMAN (conteneur gvenzl/oracle-free:full, RMAN 23.26.4, catalogue cree dans le meme conteneur ; la banniere du
 * simulateur est 19c, voir TODO.md) et documentation 19c : RMAN doit etre connecte a un catalogue de recuperation (RMAN-06002 ; la pile des
 * ordres CREATE, REPLACE et DELETE s'ouvre sur RMAN-03002, celle de LIST, PRINT et RUN non), un nom deja pris rend RMAN-03009 puis RMAN-20401,
 * PRINT et EXECUTE d'un nom inconnu RMAN-06004 (RMAN-20400) puis RMAN-06083, DELETE RMAN-03002, RMAN-06004 (RMAN-20400) puis RMAN-06710,
 * REPLACE d'un nom inconnu ecrit quand meme `replaced script`, `deleted script: nom`, PRINT rend le corps tel que tape en une ligne ou
 * sur plusieurs, LIST SCRIPT NAMES a son tableau (en-tete, base cible, colonnes, commentaire) et son message RMAN-06709.
 *
 * Discrimine par `git stash` sur src/terminal : 5 des 8 cas tombent avant. Passent des deux cotes : une commande sans
 * commentaire (TEMOIN), un `#` entre guillemets qui n'est pas coupe (TEMOIN), et « le script survit a la session », dont
 * le PRINT d'avant imprimait en dur le meme `BACKUP DATABASE;` que le corps cree (coincidence, pas une preuve).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  lab.sql(lab.dr, 'CREATE USER rman IDENTIFIED BY rman QUOTA UNLIMITED ON users;');
  lab.sql(lab.dr, 'GRANT RECOVERY_CATALOG_OWNER TO rman;');
  lab.sql(lab.dr, 'GRANT CONNECT, RESOURCE TO rman;');
  lab.rman(lab.prod, `CONNECT TARGET /;\nCONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL;\nCREATE CATALOG;\nREGISTER DATABASE;`);
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', `CONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL;`, ...lines].join('\n'));
const rmanWithoutCatalog = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('commentaires', () => {
  it('TEMOIN — une commande sans commentaire est executee', () => {
    expect(rman('LIST BACKUP SUMMARY;')).not.toContain('RMAN-01009');
  });

  it('un commentaire # apres la commande est ignore', () => {
    expect(rman('LIST BACKUP SUMMARY;  # liste courte')).not.toContain('RMAN-01009');
  });

  it('TEMOIN — un # entre guillemets reste dans la commande', () => {
    expect(rman("BACKUP DATABASE TAG 'A#B';")).toContain("tag=A#B");
  });
});

describe('scripts stockes', () => {
  it('un corps sur plusieurs lignes est enregistre, nomme et relu tel quel', () => {
    const out = rman('CREATE SCRIPT daily_backup {', '  BACKUP DATABASE;', '  DELETE NOPROMPT OBSOLETE;', '}',
      'LIST SCRIPT NAMES;', 'PRINT SCRIPT daily_backup;');
    expect(out).toContain('created script daily_backup');
    expect(out).toMatch(/List of Stored Scripts[\s\S]*\n {7}daily_backup\n\n/);
    expect(out).toContain('printing stored script: daily_backup\n{\n  BACKUP DATABASE;\n  DELETE NOPROMPT OBSOLETE;\n}');
  });

  it('EXECUTE rejoue vraiment le corps', () => {
    const out = rman('CREATE SCRIPT nightly { BACKUP DATABASE; }', 'RUN { EXECUTE SCRIPT nightly; }');
    expect(out).toContain('executing script: nightly');
    expect(out).toContain('Finished backup');
  });

  it('le script survit a la session qui l a cree', () => {
    rman('CREATE SCRIPT kept { BACKUP DATABASE; }');
    expect(rman('PRINT SCRIPT kept;')).toContain('BACKUP DATABASE;');
  });

  it('REPLACE change le corps, DELETE l efface, un script absent est refuse', () => {
    const out = rman('CREATE SCRIPT s { BACKUP DATABASE; }', 'REPLACE SCRIPT s { CROSSCHECK BACKUP; }', 'PRINT SCRIPT s;',
      'DELETE SCRIPT s;', 'PRINT SCRIPT s;');
    expect(out).toContain('replaced script s');
    expect(out).toContain('{ CROSSCHECK BACKUP; }');
    expect(out).toContain('deleted script: s');
    expect(out).toContain('RMAN-06004: Oracle error from recovery catalog database: RMAN-20400: stored script not found\nRMAN-06083: error when loading stored script s');
  });

  it('CREATE sur un nom deja pris est refuse', () => {
    expect(rman('CREATE SCRIPT dup { BACKUP DATABASE; }', 'CREATE SCRIPT dup { BACKUP DATABASE; }')).toMatch(/RMAN-03009: failure of create script command on default channel at \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d\nRMAN-20401: script already exists/);
  });

  it('sans catalogue de recuperation connecte, tout ordre de script est refuse (RMAN-06002)', () => {
    for (const command of ['CREATE SCRIPT a { BACKUP DATABASE; }', 'LIST SCRIPT NAMES;', 'PRINT SCRIPT a;', 'RUN { EXECUTE SCRIPT a; }', 'DELETE SCRIPT a;']) {
      expect(rmanWithoutCatalog(command)).toContain('RMAN-06002: command not allowed when not connected to a recovery catalog');
    }
  });

  it('LIST SCRIPT NAMES sans aucun script dit RMAN-06709', () => {
    expect(rman('LIST SCRIPT NAMES;')).toContain('        No scripts in recovery catalog');
  });

  it('LIST SCRIPT NAMES a le tableau du vrai RMAN, le commentaire sous le nom', () => {
    const out = rman("CREATE SCRIPT a { BACKUP DATABASE; }", "REPLACE SCRIPT c COMMENT 'nightly job' { BACKUP DATABASE; DELETE NOPROMPT OBSOLETE; }", 'LIST SCRIPT NAMES;', 'PRINT SCRIPT c;');
    expect(out).toContain("replaced script c");
    expect(out).toContain('\nList of Stored Scripts in Recovery Catalog\n\n\n    Scripts of Target Database ORCL\n\n       Script Name\n       Description\n       -----------------------------------------------------------------------\n       a\n\n       c\n       nightly job\n\n');
    expect(out).toContain('printing stored script: c\n{ BACKUP DATABASE; DELETE NOPROMPT OBSOLETE; }');
  });
});

/*
 * Probe: the GLOBAL stored scripts of RMAN (CREATE|REPLACE|DELETE|PRINT|EXECUTE GLOBAL SCRIPT, LIST GLOBAL SCRIPT NAMES, LIST ALL SCRIPT NAMES). The simulator refused every one of
 * them as `RMAN-01009: syntax error: found: unknown command`. Measured on the real RMAN 23.26.4 (gvenzl/oracle-free container, a recovery catalog created in the same container):
 *   a global script lives in its own namespace: a local and a global script may share a name (CREATE GLOBAL of a taken global name is RMAN-03009 + RMAN-20401);
 *   the verbs without GLOBAL look for the local script first and then for the global one, and say so: `printing stored global script: n`, `deleted global script: n`,
 *   `executing global script: n`; `replaced script` and `replaced global script` are written even when the name did not exist;
 *   LIST SCRIPT NAMES shows the target section then `Global Scripts` (two blank lines under that title), LIST GLOBAL SCRIPT NAMES the global one only, LIST ALL SCRIPT NAMES the global
 *   one first; with no scripts at all `No scripts in recovery catalog` (RMAN-06709, printed without its code) is printed; PRINT GLOBAL SCRIPT of a local name is RMAN-06004 (RMAN-20400) then RMAN-06083;
 *   without a catalog every one of them is RMAN-06002 (CREATE, REPLACE and DELETE behind RMAN-03002 `failure of ... script command`).
 * Not reproduced: the syntax error RMAN gives to a standalone EXECUTE SCRIPT (its "expecting one of" list is the 23.26 one, see TODO.md).
 *
 * Discriminated with git stash on src/terminal: every case but the two witnesses (a local script is still created, a missing catalog still refuses LIST SCRIPT NAMES) falls before the fix.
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
const withoutCatalog = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('creating, replacing and deleting global scripts', () => {
  it('TEMOIN — a local script is created as before', () => {
    expect(rman("CREATE SCRIPT loc1 COMMENT 'local one' { BACKUP DATABASE; }")).toContain('created script loc1');
  });

  it('CREATE GLOBAL SCRIPT says created global script', () => {
    expect(rman("CREATE GLOBAL SCRIPT glob1 COMMENT 'global one' { BACKUP ARCHIVELOG ALL; }")).toContain('created global script glob1');
  });

  it('a local and a global script may share a name, a second global one may not', () => {
    const output = rman('CREATE GLOBAL SCRIPT g1 { BACKUP DATABASE; }', 'CREATE SCRIPT g1 { BACKUP DATABASE; }', 'CREATE GLOBAL SCRIPT g1 { BACKUP DATABASE; }');
    expect(output).toContain('created global script g1');
    expect(output).toContain('created script g1');
    expect(output).toContain('RMAN-03009: failure of create script command on default channel at');
    expect(output).toContain('RMAN-20401: script already exists');
  });

  it('REPLACE GLOBAL SCRIPT writes replaced global script even for a new name', () => {
    expect(rman('REPLACE GLOBAL SCRIPT glob9 { BACKUP CURRENT CONTROLFILE; }')).toContain('replaced global script glob9');
  });

  it('DELETE GLOBAL SCRIPT deletes it, and a second delete is RMAN-06710', () => {
    const output = rman('CREATE GLOBAL SCRIPT g1 { BACKUP DATABASE; }', 'DELETE GLOBAL SCRIPT g1;', 'DELETE GLOBAL SCRIPT g1;');
    expect(output).toContain('deleted global script: g1');
    expect(output).toContain('RMAN-03002: failure of delete script command at');
    expect(output).toContain('RMAN-06710: script g1 not found in catalog');
  });

  it('DELETE SCRIPT deletes the local script first and then the global one of the same name', () => {
    const output = rman('CREATE GLOBAL SCRIPT g1 { BACKUP DATABASE; }', 'CREATE SCRIPT g1 { BACKUP DATABASE; }', 'DELETE SCRIPT g1;', 'DELETE SCRIPT g1;', 'DELETE SCRIPT g1;');
    expect(output.indexOf('deleted script: g1')).toBeGreaterThan(-1);
    expect(output.indexOf('deleted global script: g1')).toBeGreaterThan(output.indexOf('deleted script: g1'));
    expect(output).toContain('RMAN-06710: script g1 not found in catalog');
  });
});

describe('printing and executing', () => {
  it('PRINT SCRIPT of a name that only exists as a global script prints it as global', () => {
    const output = rman('CREATE GLOBAL SCRIPT glob1 { BACKUP ARCHIVELOG ALL; }', 'PRINT SCRIPT glob1;');
    expect(output).toContain('printing stored global script: glob1');
    expect(output).toContain('{ BACKUP ARCHIVELOG ALL; }');
  });

  it('PRINT GLOBAL SCRIPT prints the global one and not the local one of the same name', () => {
    const output = rman('CREATE GLOBAL SCRIPT g1 { BACKUP ARCHIVELOG ALL; }', 'CREATE SCRIPT g1 { BACKUP DATABASE; }', 'PRINT GLOBAL SCRIPT g1;', 'PRINT SCRIPT g1;');
    expect(output.indexOf('printing stored global script: g1')).toBeGreaterThan(-1);
    expect(output.indexOf('printing stored script: g1')).toBeGreaterThan(output.indexOf('{ BACKUP ARCHIVELOG ALL; }'));
  });

  it('PRINT GLOBAL SCRIPT of a local name fails to load it', () => {
    const output = rman('CREATE SCRIPT loc1 { BACKUP DATABASE; }', 'PRINT GLOBAL SCRIPT loc1;');
    expect(output).toContain('RMAN-06004: Oracle error from recovery catalog database: RMAN-20400: stored script not found');
    expect(output).toContain('RMAN-06083: error when loading stored script loc1');
  });

  it('EXECUTE GLOBAL SCRIPT, and EXECUTE SCRIPT of a global name, announce a global script', () => {
    const output = rman('CREATE GLOBAL SCRIPT g2 { SHOW ALL; }', 'RUN { EXECUTE GLOBAL SCRIPT g2; }', 'RUN { EXECUTE SCRIPT g2; }');
    expect(output.match(/executing global script: g2/g)).toHaveLength(2);
  });
});

describe('listing', () => {
  const both = (): string => rman("CREATE SCRIPT l2 COMMENT 'local two' { BACKUP DATABASE; }", "CREATE GLOBAL SCRIPT g2 COMMENT 'gc2' { BACKUP ARCHIVELOG ALL; }");

  it('LIST SCRIPT NAMES shows the target section then the global one', () => {
    const output = both() + rman('LIST SCRIPT NAMES;');
    const listed = output.slice(output.lastIndexOf('List of Stored Scripts in Recovery Catalog'));
    expect(listed.indexOf('Scripts of Target Database')).toBeGreaterThan(-1);
    expect(listed.indexOf('Global Scripts')).toBeGreaterThan(listed.indexOf('Scripts of Target Database'));
    expect(listed).toContain('    Global Scripts\n\n\n       Script Name\n       Description\n       -----------------------------------------------------------------------\n       g2\n       gc2');
  });

  it('LIST GLOBAL SCRIPT NAMES shows the global section only', () => {
    const listed = rman("CREATE SCRIPT l2 { BACKUP DATABASE; }", "CREATE GLOBAL SCRIPT g2 COMMENT 'gc2' { BACKUP ARCHIVELOG ALL; }", 'LIST GLOBAL SCRIPT NAMES;');
    const section = listed.slice(listed.lastIndexOf('List of Stored Scripts in Recovery Catalog'));
    expect(section).toContain('Global Scripts');
    expect(section).not.toContain('Scripts of Target Database');
    expect(section).not.toContain('l2');
  });

  it('LIST ALL SCRIPT NAMES shows the global section first', () => {
    const output = rman("CREATE SCRIPT l2 { BACKUP DATABASE; }", "CREATE GLOBAL SCRIPT g2 { BACKUP ARCHIVELOG ALL; }", 'LIST ALL SCRIPT NAMES;');
    const listed = output.slice(output.lastIndexOf('List of Stored Scripts in Recovery Catalog'));
    expect(listed.indexOf('Global Scripts')).toBeGreaterThan(-1);
    expect(listed.indexOf('Scripts of Target Database')).toBeGreaterThan(listed.indexOf('Global Scripts'));
  });

  it('with no script at all, the RMAN-06709 text (printed without its code)', () => {
    expect(rman('LIST GLOBAL SCRIPT NAMES;', 'LIST ALL SCRIPT NAMES;').match(/No scripts in recovery catalog/g)).toHaveLength(2);
  });
});

describe('without a recovery catalog', () => {
  it('TEMOIN — LIST SCRIPT NAMES is still RMAN-06002', () => {
    expect(withoutCatalog('LIST SCRIPT NAMES;')).toContain('RMAN-06002: command not allowed when not connected to a recovery catalog');
  });

  it('the global forms are RMAN-06002, not a syntax error', () => {
    for (const command of ['LIST GLOBAL SCRIPT NAMES;', 'LIST ALL SCRIPT NAMES;', 'PRINT GLOBAL SCRIPT zz;']) {
      const output = withoutCatalog(command);
      expect(output).toContain('RMAN-06002: command not allowed when not connected to a recovery catalog');
      expect(output).not.toContain('RMAN-01009');
    }
  });

  it('CREATE GLOBAL SCRIPT is RMAN-03002 then RMAN-06002', () => {
    const output = withoutCatalog('CREATE GLOBAL SCRIPT zz { BACKUP DATABASE; }');
    expect(output).toContain('RMAN-03002: failure of create script command at');
    expect(output).toContain('RMAN-06002: command not allowed when not connected to a recovery catalog');
  });
});

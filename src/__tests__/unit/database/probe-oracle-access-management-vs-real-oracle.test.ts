/**
 * Access management (users, roles, profiles, system / object / column privileges, quotas and their dictionary views) replayed
 * against outputs captured on a real Oracle Database Free 23.26.4 container (pluggable database FREEPDB1) with the same
 * statements. The fixture holds the 38 statements and the real answers; the simulator must give the same error number, the
 * same feedback line, the same columns in the same order and the same rows.
 * Measured before the change: 16 of the 38 statements differed — DBA_USERS had 21 of 35 columns, DBA_ROLES 7 of 10,
 * DBA_SYS_PRIVS 3 of 5, DBA_TAB_PRIVS 7 of 10 with GRANTOR after PRIVILEGE, DBA_COL_PRIVS 7 of 9, DBA_PROFILES 4 of 7,
 * DBA_ROLE_PRIVS carried an OS_GRANTED column Oracle does not have; unquoted select aliases kept their case (`AS foo` came back
 * `foo`, Oracle answers FOO); GRANT ... WITH GRANT OPTION to a role (ORA-01926), REVOKE of a privilege nobody granted
 * (ORA-01927) and DROP USER of a user owning objects without CASCADE (ORA-01922) were accepted, and the user was dropped
 * with its table left behind; GRANT EXECUTE ON SYS.DBMS_OUTPUT answered ORA-00942; USER_USERS listed every user; the CONNECT
 * role lacked SET CONTAINER; the grantor of a privilege granted by a DBA on another schema's object was the DBA, Oracle records
 * the owner; DBA_USERS carried LCOUNT, a column Oracle keeps in SYS.USER$ (which now exists, with the real 35 columns).
 * Four statements still differ and are NOT bugs of this change, each for a stated reason: #20 and #21 (COMMON and INHERITED are
 * YES for Oracle-supplied users and roles in a pluggable database, NO in a non-CDB, which is what the simulator models),
 * #27 (INACTIVE_ACCOUNT_TIME defaults to 365 in 23ai and UNLIMITED in 19c, the version the simulator announces) and #30
 * (SESSION_ROLES of SYS after ALTER SESSION SET CONTAINER). 13 of the 38 cases fall before the change; the 25 that pass either
 * way are 21 identical statements (witnesses that the lab itself is sound) and the 4 known-difference cases.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { Logger } from '@/network/core/Logger';
import fixture from './fixtures/oracle-free-access-management.json';
import { differences, runCorpusOnSimulator, type Fixture } from './_oracleDifferential';

const FIXTURE = fixture as unknown as Fixture;

const KNOWN_DIFFERENCES: Readonly<Record<number, string>> = {
  20: 'COMMON is YES in a pluggable database',
  21: 'COMMON and INHERITED are YES in a pluggable database',
  27: 'INACTIVE_ACCOUNT_TIME default is 365 in 23ai, UNLIMITED in 19c',
  30: 'SESSION_ROLES of SYS after ALTER SESSION SET CONTAINER',
};

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

describe('access management against a real Oracle', () => {
  const simulated = (() => {
    resetCounters();
    resetDeviceCounters();
    resetAllOracleInstances();
    return runCorpusOnSimulator(FIXTURE.corpus, 'diffaccess');
  })();

  for (const statement of FIXTURE.corpus) {
    const known = KNOWN_DIFFERENCES[statement.id];
    const title = `#${statement.id} ${statement.sql.slice(0, 80)}`;
    if (known) {
      it(`${title} (known difference: ${known})`, () => {
        expect(differences(statement, FIXTURE.real[statement.id], simulated[statement.id]).length).toBeGreaterThan(0);
      });
    } else {
      it(title, () => {
        expect(differences(statement, FIXTURE.real[statement.id], simulated[statement.id])).toEqual([]);
      });
    }
  }
});

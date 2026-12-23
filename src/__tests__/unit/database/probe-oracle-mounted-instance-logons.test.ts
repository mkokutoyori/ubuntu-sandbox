/**
 * Une instance MONTEE et ses connexions. Mesure de reference : Oracle 19.3 (conteneur
 * doctorkirk/oracle-19c, non-CDB ORCLCDB), decembre 2026, apres le passage de LREG (quelques
 * secondes apres `startup mount`, le listener dit encore BLOCKED ; le delai de LREG reste au TODO).
 *  - `lsnrctl status` a MOUNT : `Instance "ORCLCDB", status READY` ; a NOMOUNT : `status BLOCKED`.
 *  - Un utilisateur ordinaire a MOUNT, par le listener comme en local (bequeath), recoit
 *    `ORA-01033: ORACLE initialization or shutdown in progress`, puis `Process ID: 0` et
 *    `Session ID: 0 Serial number: 0` ; le mot de passe n'est pas examine (un faux donne la meme
 *    chose). En local a NOMOUNT, meme reponse.
 *  - SYSDBA par le listener a MOUNT se connecte et tourne sous le service de la base :
 *    SYS_CONTEXT('USERENV','SERVICE_NAME') et V$SESSION.SERVICE_NAME valent ORCLCDB, alors que
 *    V$ACTIVE_SERVICES ne liste que SYS$BACKGROUND et SYS$USERS (le service est connu de
 *    V$SERVICES sans tourner).
 *  - A NOMOUNT, par le listener et sans enregistrement statique (le listener.ora du conteneur n'a pas
 *    de SID_LIST), ordinaire comme SYSDBA : ORA-12528. Le listener.ora par defaut du simulateur
 *    declare ORCL en statique : le client passe alors par ce gestionnaire et c'est l'instance qui
 *    repond ORA-01033, comme sur une base reelle enregistree ainsi.
 *  - Un service enregistre en statique ET par LREG est liste `has 2 instance(s)` : la ligne
 *    `status UNKNOWN` du gestionnaire statique d'abord (`"DEDICATED" established:0 refused:0`, sans
 *    `state:`), puis celle de l'instance (`READY` ou `BLOCKED`, `state:ready`). Trois connexions par
 *    ce service comptent sur le gestionnaire de l'instance, le statique reste a 0 ; une connexion a
 *    un service inconnu (ORA-12514) ne compte sur aucun gestionnaire.
 *  - SYS lit DUAL a NOMOUNT et a MOUNT (`select 1 from dual`, `sys.dual`, SYS_CONTEXT), mais une vue
 *    du dictionnaire a MOUNT repond `ORA-01219: database or pluggable database not open: queries
 *    allowed on fixed tables or views only`.
 *
 * MESURE avant correction, dans le simulateur : le listener disait BLOCKED a MOUNT et refusait tout
 * client par ORA-12528 ; en local, un utilisateur ordinaire a MOUNT ou NOMOUNT recevait ORA-01034
 * (la reponse d'une instance ARRETEE) sans les deux lignes Process/Session ; `select ... from dual`
 * a MOUNT repondait ORA-01219, dont le texte disait `fixed tables/views only` ; le listener
 * listait ORCL une seule fois et ajoutait chaque ORA-12514 aux refus du gestionnaire.
 *
 * Discriminee avec `git stash` de src/database et src/terminal : 8 des 10 cas tombent. Passent des deux
 * cotes, NOMMES : « sans enregistrement statique, a NOMOUNT le listener refuse tout client par
 * ORA-12528 » (non-regression, c'etait deja juste) et le temoin « une instance arretee repond
 * ORA-01034 », qui prouve que le laboratoire atteint bien le chemin de connexion.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typeStatement } from '@/__tests__/support/sqlplusTyping';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

const LISTENER_ORA = '/u01/app/oracle/product/19c/dbhome_1/network/admin/listener.ora';
const LISTENER_WITHOUT_STATIC_SERVICES = 'LISTENER = (DESCRIPTION_LIST = (DESCRIPTION = (ADDRESS = (PROTOCOL = TCP)(HOST = 0.0.0.0)(PORT = 1521))))';

const REFUSED_WHILE_STARTING = [
  'ERROR:',
  'ORA-01033: ORACLE initialization or shutdown in progress',
  'Process ID: 0',
  'Session ID: 0 Serial number: 0',
].join('\n');

function lab() {
  const server = new LinuxServer('linux-server', 'db1', 100, 100);
  const sql = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  const run = (statement: string): string => typeStatement(sql, statement).join('\n');
  const shell = (command: string): string => server.executeShellCommandSync(command);
  const column = (statement: string): string[] => {
    const lines = typeStatement(sql, statement);
    const rule = lines.findIndex((l) => /^-+(\s+-+)*$/.test(l));
    return lines.slice(rule + 1).map((l) => l.trim()).filter((l) => l !== '' && !/rows? selected/.test(l));
  };
  const restartIn = (mode: 'mount' | 'nomount'): void => {
    run('shutdown immediate');
    run(`startup ${mode}`);
  };
  return { run, shell, column, restartIn };
}

describe('a mounted instance is READY for the listener, and only SYSDBA gets in', () => {
  it('lsnrctl announces the database service READY at MOUNT and BLOCKED at NOMOUNT', () => {
    const { shell, restartIn } = lab();
    shell(`echo '${LISTENER_WITHOUT_STATIC_SERVICES}' > ${LISTENER_ORA}; lsnrctl reload`);
    restartIn('mount');
    expect(shell('lsnrctl status')).toMatch(/Service "ORCL" has 1 instance\(s\)\.\n {2}Instance "ORCL", status READY/);
    restartIn('nomount');
    expect(shell('lsnrctl status')).toMatch(/Service "ORCL" has 1 instance\(s\)\.\n {2}Instance "ORCL", status BLOCKED/);
  });

  it('an ordinary user through the listener at MOUNT is refused with ORA-01033 and the no-session lines', () => {
    const { run, restartIn } = lab();
    restartIn('mount');
    expect(run('connect system/oracle@//localhost:1521/ORCL')).toContain(REFUSED_WHILE_STARTING);
  });

  it('the password is not examined while the database is mounted', () => {
    const { run, restartIn } = lab();
    restartIn('mount');
    expect(run('connect system/wrong@//localhost:1521/ORCL')).toContain(REFUSED_WHILE_STARTING);
  });

  it('a local ordinary login at MOUNT and at NOMOUNT is ORA-01033, not the ORA-01034 of a stopped instance', () => {
    const { run, restartIn } = lab();
    restartIn('mount');
    expect(run('connect system/oracle')).toContain(REFUSED_WHILE_STARTING);
    run('connect / as sysdba');
    restartIn('nomount');
    expect(run('connect system/oracle')).toContain(REFUSED_WHILE_STARTING);
  });

  it('SYSDBA through the listener at MOUNT connects and runs under the database service', () => {
    const { run, column, restartIn } = lab();
    restartIn('mount');
    expect(run('connect sys/oracle@//localhost:1521/ORCL as sysdba')).toMatch(/Connected/);
    expect(column("select sys_context('userenv','service_name') from dual;")).toEqual(['ORCL']);
    expect(column("select service_name from v$session where sid = sys_context('userenv','sid');")).toEqual(['ORCL']);
    expect(column('select name from v$active_services order by 1;')).toEqual(['SYS$BACKGROUND', 'SYS$USERS']);
  });

  it('without a static registration, at NOMOUNT the listener refuses every client with ORA-12528', () => {
    const { run, shell, restartIn } = lab();
    shell(`echo '${LISTENER_WITHOUT_STATIC_SERVICES}' > ${LISTENER_ORA}; lsnrctl reload`);
    restartIn('nomount');
    expect(run('connect system/oracle@//localhost:1521/ORCL')).toContain('ORA-12528');
    run('connect / as sysdba');
    expect(run('connect sys/oracle@//localhost:1521/ORCL as sysdba')).toContain('ORA-12528');
  });

  it('with the static registration of the default listener.ora, an ordinary client at NOMOUNT reaches the instance and gets ORA-01033', () => {
    const { run, restartIn } = lab();
    restartIn('nomount');
    expect(run('connect system/oracle@//localhost:1521/ORCL')).toContain(REFUSED_WHILE_STARTING);
  });

  it('SYS reads DUAL before the database is open, and only DUAL besides the fixed views', () => {
    const { run, column, restartIn } = lab();
    restartIn('nomount');
    expect(column('select 1 from dual;')).toEqual(['1']);
    expect(column("select sys_context('userenv','service_name') from dual;")).toEqual(['SYS$USERS']);
    run('alter database mount;');
    expect(column('select count(*) from sys.dual;')).toEqual(['1']);
    expect(run('select count(*) from dba_users;')).toContain([
      'select count(*) from dba_users',
      '                     *',
      'ERROR at line 1:',
      'ORA-01219: database or pluggable database not open: queries allowed on fixed',
      'tables or views only',
    ].join('\n'));
  });

  it('a service registered both statically and by the instance is listed twice, UNKNOWN first, and connections count on the instance handler', () => {
    const { run, shell } = lab();
    run('connect system/oracle@//localhost:1521/ORCL');
    run('connect system/oracle@//localhost:1521/NOSUCH');
    expect(shell('lsnrctl services')).toContain([
      'Service "ORCL" has 2 instance(s).',
      '  Instance "ORCL", status UNKNOWN, has 1 handler(s) for this service...',
      '    Handler(s):',
      '      "DEDICATED" established:0 refused:0',
      '         LOCAL SERVER',
      '  Instance "ORCL", status READY, has 1 handler(s) for this service...',
      '    Handler(s):',
      '      "DEDICATED" established:1 refused:0 state:ready',
      '         LOCAL SERVER',
    ].join('\n'));
  });

  it('witness: a stopped instance answers ORA-01034', () => {
    const { run } = lab();
    run('shutdown immediate');
    expect(run('connect system/oracle')).toContain('ORA-01034: ORACLE not available');
  });
});

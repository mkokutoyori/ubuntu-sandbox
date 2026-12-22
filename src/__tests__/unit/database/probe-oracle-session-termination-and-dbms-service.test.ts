/**
 * Sonde — terminer une session : un seul modele pour ALTER SYSTEM KILL/DISCONNECT SESSION et DBMS_SERVICE.
 *
 * Mesure sur un 19c non-CDB (ORCLCDB), victimes en bequeath et par le listener :
 *   - le journal d'alerte ecrit un bloc « KILL SESSION for sid=(S, N): » avec Reason, Mode, Requestor, Owner et
 *     Result ; le Mode vaut KILL {SOFT | HARD SAFE | HARD FORCE} {DISCONNECT|-}/{POST_TXN|-}/{NO_REPLAY|-} ; un mode
 *     dur est precede de « Process termination requested for pid P [source = rdbms], [info = 2] [request issued by
 *     pid: R, uid: 54321] » ; le simulateur ecrivait « Kill Session#: S, Serial#: N » ;
 *   - la victime recoit ORA-00028 (doux), ORA-00045 (NOREPLAY), ORA-03113 par le reseau ou ORA-03135 en bequeath
 *     suivis de « Process ID » / « Session ID » (dur) ; apres un mode dur la session disparait de V$SESSION et
 *     l'appel suivant repond ORA-03114 ; le simulateur repondait ORA-00028 a tout et gardait la session ;
 *   - DISCONNECT … POST_TRANSACTION laisse finir la transaction en cours : la victime reste INACTIVE, son COMMIT
 *     aboutit, l'appel d'apres recoit ORA-00028 ;
 *   - tuer sa propre session repond ORA-00027 et ecrit un bloc « Owner = N/A », « Result = ORA-27 » ;
 *   - POST_TRANSACTION est un seul mot ; `post transaction` et `IMMEDIATE NOREPLAY` repondent ORA-00933 ;
 *   - une session inconnue repond ORA-00030 et ecrit un bloc « Owner = N/A », « Result = ORA-30 » ; un identifiant
 *     invalide (`'abc'`, `'99999,1'`) repond ORA-00026 sans bloc ;
 *   - FORCE (un seul des trois mots IMMEDIATE, NOREPLAY, FORCE ; apres POST_TRANSACTION) termine en mode KILL HARD
 *     FORCE et rend « System altered. » meme a une session inconnue ou a un identifiant invalide ; le simulateur
 *     refusait le mot ;
 *   - TIMEOUT n : -1, x et une valeur absente repondent ORA-01722 (etoile sous la valeur, ou sous la derniere lettre
 *     de TIMEOUT), 1.5 repond ORA-02017 ; sur une session au repos c'est un KILL doux ordinaire ;
 *   - DBMS_SERVICE : GOAL, CLB_GOAL, DTP, AQ, FAILOVER_* et EDITION sont enregistres et rendus par DBA_SERVICES et
 *     V$ACTIVE_SERVICES ; MODIFY_SERVICE reecrit toujours les quatre attributs de failover ; ORA-44315, ORA-44316,
 *     ORA-01426 et PLS-00306 avec leurs piles ; START/STOP ecrivent « Started service s/n/n » et « Stopped service
 *     s » ; DISCONNECT_SESSION et STOP_SERVICE IMMEDIATE terminent les sessions du service, l'appelant excepte ;
 *     avec drain_timeout, SVCB les termine a l'echeance.
 *
 * Discriminee avec `git stash` de src/database, src/terminal et src/adapters : 20 des 23 cas tombent.
 * Passent dans les deux cas :
 *   - « TEMOIN — une session hors du service traverse STOP_SERVICE IMMEDIATE » : temoin du lab ;
 *   - « une session inconnue repond toujours ORA-00030 » : non-regression ;
 *   - « drain_timeout sans IMMEDIATE ne termine personne » : non-regression, l'ancien STOP_SERVICE ne terminait
 *     aucune session ; le cas garde la frontiere du drainage, qui ne tue qu'avec IMMEDIATE.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

const ALERT = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';

let clock: VirtualTimeScheduler;
let client: LinuxServer;
let dbhost: LinuxServer;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  client = new LinuxServer('linux-server', 'appclient', 0, 0);
  dbhost = new LinuxServer('linux-server', 'dbhost', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'sw1', 8, 0, 0);
  new Cable('c1').connect(client.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(dbhost.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  dbhost.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  client.setHostname('appclient');
  dbhost.setHostname('dbhost');
  SqlPlusSubShell.create(dbhost, ['/', 'as', 'sysdba']).subShell.dispose();
  SqlPlusSubShell.create(client, ['/', 'as', 'sysdba']).subShell.dispose();
  const sys = session(dbhost, ['/', 'as', 'sysdba']);
  sys.run('GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO hr;');
  sys.run('CREATE TABLE hr.t (n NUMBER);');
  sys.close();
});

afterEach(() => __setDefaultScheduler(null));

function session(host: LinuxServer, args: string[]) {
  const created = SqlPlusSubShell.create(host, args);
  return {
    login: created.loginOutput.join('\n'),
    run: (sql: string) => created.subShell.processLine(sql).output.join('\n'),
    close: () => created.subShell.dispose(),
  };
}

function sys(sql: string): string {
  const s = session(dbhost, ['/', 'as', 'sysdba']);
  const out = s.run(sql);
  s.close();
  return out;
}

function sidSerialOf(username: string): string {
  return /\d+,\d+/.exec(sys(`SELECT sid||','||serial# FROM v$session WHERE username = '${username}';`))?.[0] ?? '0,0';
}

function alertAfter(run: () => void): string {
  const before = (dbhost.readFileForEditor(ALERT) ?? '').length;
  run();
  return (dbhost.readFileForEditor(ALERT) ?? '').slice(before);
}

const block = (sid: string, reason: string, mode: string, owner: RegExp | string, result: string): RegExp => new RegExp([
  `KILL SESSION for sid=\\(${sid.replace(',', ', ')}\\):`,
  `  Reason = ${reason}`,
  `  Mode = ${mode.replace(/[/-]/g, '\\$&')}`,
  '  Requestor = (?:USER|SVCB) \\(orapid = (\\d+), ospid = \\1, inst = 1\\)',
  typeof owner === 'string' ? `  Owner = ${owner}` : owner.source,
  `  Result = ${result}`,
].join('\n'));

const USER_OWNER = /  Owner = Process: USER \(orapid = (\d+), ospid = \d+\)/;

describe('ALTER SYSTEM KILL SESSION et DISCONNECT SESSION', () => {
  it('KILL doux : bloc du journal d alerte, ORA-00028 puis ORA-01012', () => {
    const victim = session(dbhost, ['hr/hr']);
    const target = sidSerialOf('HR');
    const alert = alertAfter(() => expect(sys(`ALTER SYSTEM KILL SESSION '${target}';`)).toContain('System altered.'));
    expect(alert).toMatch(block(target, 'alter system kill session', 'KILL SOFT -/-/-', USER_OWNER, 'ORA-0'));
    expect(alert).not.toMatch(/Process termination requested/);
    expect(sys("SELECT status FROM v$session WHERE username = 'HR';")).toMatch(/KILLED/);
    expect(victim.run('SELECT 1 FROM dual;')).toContain('ORA-00028: your session has been killed');
    expect(victim.run('SELECT 2 FROM dual;')).toContain('ORA-01012: not logged on');
    victim.close();
  });

  it('KILL IMMEDIATE en bequeath : processus termine, ORA-03135 avec le pid, puis ORA-03114', () => {
    const victim = session(dbhost, ['hr/hr']);
    const target = sidSerialOf('HR');
    const alert = alertAfter(() => sys(`ALTER SYSTEM KILL SESSION '${target}' IMMEDIATE;`));
    const pid = /Process termination requested for pid (\d+) \[source = rdbms\], \[info = 2\] \[request issued by pid: \d+, uid: 54321\]/.exec(alert)?.[1];
    expect(pid).toBeDefined();
    expect(alert).toMatch(block(target, 'alter system kill session', 'KILL HARD SAFE -/-/-', `Process: USER \\(orapid = ${pid}, ospid = ${pid}\\)`, 'ORA-0'));
    expect(sys("SELECT status FROM v$session WHERE username = 'HR';")).toContain('no rows selected');
    const [sid, serial] = target.split(',');
    expect(victim.run('SELECT 1 FROM dual;')).toContain(
      `ORA-03135: connection lost contact\nProcess ID: ${pid}\nSession ID: ${sid} Serial number: ${serial}`);
    expect(victim.run('SELECT 2 FROM dual;')).toBe('ERROR:\nORA-03114: not connected to ORACLE');
    victim.close();
  });

  it('KILL IMMEDIATE par le listener : la victime distante lit ORA-03113', () => {
    const victim = session(client, ['hr/hr@//10.0.0.2:1521/ORCL']);
    expect(victim.login).toContain('Connected to:');
    sys(`ALTER SYSTEM KILL SESSION '${sidSerialOf('HR')}' IMMEDIATE;`);
    expect(victim.run('SELECT 1 FROM dual;')).toMatch(/ORA-03113: end-of-file on communication channel\nProcess ID: \d+\nSession ID: \d+ Serial number: \d+/);
    expect(victim.run('SELECT 2 FROM dual;')).toContain('ORA-03114: not connected to ORACLE');
    victim.close();
  });

  it('KILL NOREPLAY : ORA-00045 et le mode -/-/NO_REPLAY', () => {
    const victim = session(dbhost, ['hr/hr']);
    const target = sidSerialOf('HR');
    const alert = alertAfter(() => sys(`ALTER SYSTEM KILL SESSION '${target}' NOREPLAY;`));
    expect(alert).toMatch(block(target, 'alter system kill session', 'KILL SOFT -/-/NO_REPLAY', USER_OWNER, 'ORA-0'));
    expect(victim.run('SELECT 1 FROM dual;')).toContain('ORA-00045: Your session has been terminated with no replay.');
    expect(victim.run('SELECT 2 FROM dual;')).toContain('ORA-01012: not logged on');
    victim.close();
  });

  it('DISCONNECT POST_TRANSACTION laisse finir la transaction, puis termine la session', () => {
    const victim = session(dbhost, ['hr/hr']);
    victim.run('INSERT INTO hr.t VALUES (1);');
    const target = sidSerialOf('HR');
    const alert = alertAfter(() => sys(`ALTER SYSTEM DISCONNECT SESSION '${target}' POST_TRANSACTION;`));
    expect(alert).toMatch(block(target, 'alter system disconnect session', 'KILL SOFT DISCONNECT/POST_TXN/-', USER_OWNER, 'ORA-0'));
    expect(sys("SELECT status FROM v$session WHERE username = 'HR';")).toMatch(/INACTIVE/);
    expect(victim.run('INSERT INTO hr.t VALUES (2);')).toContain('1 row created.');
    expect(victim.run('COMMIT;')).toContain('Commit complete.');
    expect(victim.run('SELECT 3 FROM dual;')).toContain('ORA-00028: your session has been killed');
    expect(sys('SELECT count(*) FROM hr.t;')).toMatch(/^\s+2$/m);
    victim.close();
  });

  it('DISCONNECT IMMEDIATE et POST_TRANSACTION NOREPLAY ecrivent leurs modes', () => {
    const first = session(dbhost, ['hr/hr']);
    let target = sidSerialOf('HR');
    let alert = alertAfter(() => sys(`ALTER SYSTEM DISCONNECT SESSION '${target}' IMMEDIATE;`));
    expect(alert).toMatch(block(target, 'alter system disconnect session', 'KILL HARD SAFE DISCONNECT/-/-', USER_OWNER, 'ORA-0'));
    expect(first.run('SELECT 1 FROM dual;')).toContain('ORA-03135: connection lost contact');
    first.close();
    const second = session(dbhost, ['hr/hr']);
    target = sidSerialOf('HR');
    alert = alertAfter(() => sys(`ALTER SYSTEM DISCONNECT SESSION '${target}' POST_TRANSACTION NOREPLAY;`));
    expect(alert).toMatch(block(target, 'alter system disconnect session', 'KILL SOFT DISCONNECT/POST_TXN/NO_REPLAY', USER_OWNER, 'ORA-0'));
    expect(second.run('SELECT 1 FROM dual;')).toContain('ORA-00045');
    second.close();
  });

  it('tuer sa propre session repond ORA-00027 et ecrit Owner = N/A', () => {
    const own = session(dbhost, ['/', 'as', 'sysdba']);
    const target = /\d+,\d+/.exec(own.run("SELECT sid||','||serial# FROM v$session WHERE sid = sys_context('userenv','sid');"))?.[0] ?? '';
    let answer = '';
    const alert = alertAfter(() => { answer = own.run(`ALTER SYSTEM KILL SESSION '${target}';`); });
    expect(answer).toContain('ORA-00027: cannot kill current session');
    expect(alert).toMatch(block(target, 'alter system kill session', 'KILL SOFT -/-/-', 'N/A', 'ORA-27'));
    expect(own.run('SELECT 1 FROM dual;')).not.toContain('ORA-');
    own.close();
  });

  it('POST_TRANSACTION est un seul mot ; IMMEDIATE NOREPLAY est refuse', () => {
    expect(sys("ALTER SYSTEM DISCONNECT SESSION '300,1' post transaction;")).toBe([
      "ALTER SYSTEM DISCONNECT SESSION '300,1' post transaction",
      `${' '.repeat("ALTER SYSTEM DISCONNECT SESSION '300,1' ".length)}*`,
      'ERROR at line 1:',
      'ORA-00933: SQL command not properly ended',
    ].join('\n') + '\n\n');
    expect(sys("ALTER SYSTEM KILL SESSION '300,1' IMMEDIATE NOREPLAY;")).toContain('ORA-00933: SQL command not properly ended');
    expect(sys("ALTER SYSTEM DISCONNECT SESSION '300,1' POST_TRANSACTION IMMEDIATE;")).toContain('ORA-00030');
  });

  it('une session inconnue repond toujours ORA-00030', () => {
    expect(sys("ALTER SYSTEM KILL SESSION '300,1';")).toContain('ORA-00030: User session ID does not exist.');
  });

  it('une session inconnue ecrit son bloc Result = ORA-30 ; un identifiant invalide n en ecrit aucun', () => {
    let alert = alertAfter(() => expect(sys("ALTER SYSTEM KILL SESSION '300,1' IMMEDIATE;")).toContain('ORA-00030'));
    expect(alert).toMatch(block('300,1', 'alter system kill session', 'KILL HARD SAFE -/-/-', 'N/A', 'ORA-30'));
    expect(alert).not.toMatch(/Process termination requested/);
    alert = alertAfter(() => expect(sys("ALTER SYSTEM KILL SESSION 'abc';")).toContain('ORA-00026: missing or invalid session ID'));
    expect(alert).not.toContain('KILL SESSION for sid');
  });
});

describe('ALTER SYSTEM KILL SESSION … FORCE et TIMEOUT', () => {
  it('FORCE coupe une session vivante : mode HARD FORCE, ORA-03113 par le listener', () => {
    const victim = session(client, ['hr/hr@//10.0.0.2:1521/ORCL']);
    const target = sidSerialOf('HR');
    const alert = alertAfter(() => expect(sys(`ALTER SYSTEM KILL SESSION '${target}' FORCE;`)).toContain('System altered.'));
    expect(alert).toMatch(/Process termination requested for pid \d+ \[source = rdbms\]/);
    expect(alert).toMatch(block(target, 'alter system kill session', 'KILL HARD FORCE -/-/-', USER_OWNER, 'ORA-0'));
    expect(victim.run('SELECT 1 FROM dual;')).toMatch(/ORA-03113: end-of-file on communication channel\nProcess ID: \d+/);
    expect(sys("SELECT status FROM v$session WHERE username = 'HR';")).toContain('no rows selected');
    victim.close();
  });

  it('FORCE rend System altered. a une session inconnue (bloc ORA-30) et a un identifiant invalide (sans bloc)', () => {
    let alert = alertAfter(() => expect(sys("ALTER SYSTEM KILL SESSION '300,1' FORCE;")).toBe('\nSystem altered.\n'));
    expect(alert).toMatch(block('300,1', 'alter system kill session', 'KILL HARD FORCE -/-/-', 'N/A', 'ORA-30'));
    alert = alertAfter(() => expect(sys("ALTER SYSTEM DISCONNECT SESSION '300,1' POST_TRANSACTION FORCE;")).toBe('\nSystem altered.\n'));
    expect(alert).toMatch(block('300,1', 'alter system disconnect session', 'KILL HARD FORCE DISCONNECT/POST_TXN/-', 'N/A', 'ORA-30'));
    for (const id of ['abc', '99999,1']) {
      alert = alertAfter(() => expect(sys(`ALTER SYSTEM KILL SESSION '${id}' FORCE;`)).toBe('\nSystem altered.\n'));
      expect(alert).not.toContain('KILL SESSION for sid');
    }
  });

  it('FORCE exclut IMMEDIATE et NOREPLAY et vient apres POST_TRANSACTION', () => {
    const refused = (statement: string, word: string): string => [
      statement, `${' '.repeat(statement.lastIndexOf(word))}*`, 'ERROR at line 1:', 'ORA-00933: SQL command not properly ended',
    ].join('\n') + '\n\n';
    for (const [statement, word] of [
      ["ALTER SYSTEM KILL SESSION '300,1' IMMEDIATE FORCE", 'FORCE'],
      ["ALTER SYSTEM KILL SESSION '300,1' FORCE NOREPLAY", 'NOREPLAY'],
      ["ALTER SYSTEM DISCONNECT SESSION '300,1' FORCE POST_TRANSACTION", 'POST_TRANSACTION'],
    ]) expect(sys(`${statement};`)).toBe(refused(statement, word));
  });

  it('TIMEOUT veut un entier : ORA-01722 sous la valeur, ORA-02017 pour 1.5', () => {
    const located = (statement: string, column: number, error: string): string => [
      statement, `${' '.repeat(column)}*`, 'ERROR at line 1:', error,
    ].join('\n') + '\n\n';
    const prefix = "ALTER SYSTEM KILL SESSION '300,1' TIMEOUT ";
    expect(sys(`${prefix}-1;`)).toBe(located(`${prefix}-1`, prefix.length, 'ORA-01722: invalid number'));
    expect(sys(`${prefix}x;`)).toBe(located(`${prefix}x`, prefix.length, 'ORA-01722: invalid number'));
    expect(sys(`${prefix}1.5;`)).toBe(located(`${prefix}1.5`, prefix.length, 'ORA-02017: integer value required'));
    const bare = "ALTER SYSTEM KILL SESSION '300,1' FORCE TIMEOUT";
    expect(sys(`${bare};`)).toBe(located(bare, bare.length - 1, 'ORA-01722: invalid number'));
    expect(sys("ALTER SYSTEM DISCONNECT SESSION '300,1' POST_TRANSACTION TIMEOUT 5;")).toContain('ORA-00030');
  });

  it('TIMEOUT sur une session au repos : un KILL doux ordinaire', () => {
    const victim = session(dbhost, ['hr/hr']);
    const target = sidSerialOf('HR');
    const alert = alertAfter(() => expect(sys(`ALTER SYSTEM KILL SESSION '${target}' TIMEOUT 5;`)).toContain('System altered.'));
    expect(alert).toMatch(block(target, 'alter system kill session', 'KILL SOFT -/-/-', USER_OWNER, 'ORA-0'));
    expect(victim.run('SELECT 1 FROM dual;')).toContain('ORA-00028: your session has been killed');
    victim.close();
  });
});

describe('DBMS_SERVICE', () => {
  it('les attributs du service sont enregistres et lus par DBA_SERVICES et V$ACTIVE_SERVICES', () => {
    sys("EXEC dbms_service.create_service('svc_m', 'svc_m', goal => dbms_service.goal_throughput, clb_goal => dbms_service.clb_goal_short, failover_method => 'BASIC', failover_type => 'SELECT', failover_retries => 3, failover_delay => 5, edition => 'ora$base')");
    const created = sys("SELECT goal||'/'||clb_goal||'/'||dtp||'/'||aq_ha_notifications||'/'||failover_method||'/'||failover_type||'/'||failover_retries||'/'||failover_delay||'/'||edition v FROM dba_services WHERE name = 'svc_m';");
    expect(created).toContain('THROUGHPUT/SHORT/N/NO/BASIC/SELECT/3/5/ORA$BASE');
    sys("EXEC dbms_service.modify_service('svc_m', dtp => true)");
    const modified = sys("SELECT goal||'/'||clb_goal||'/'||dtp||'/'||failover_method||'/'||failover_retries||'/'||edition v FROM dba_services WHERE name = 'svc_m';");
    expect(modified).toContain('THROUGHPUT/SHORT/Y///ORA$BASE');
    sys("EXEC dbms_service.start_service('svc_m')");
    expect(sys("SELECT goal||'/'||clb_goal||'/'||dtp v FROM v$active_services WHERE name = 'svc_m';")).toContain('THROUGHPUT/SHORT/Y');
  });

  it('les refus portent les erreurs et les piles mesurees', () => {
    sys("EXEC dbms_service.create_service('svc_m', 'svc_m')");
    expect(sys("EXEC dbms_service.modify_service('svc_m')")).toContain([
      'ORA-44315: all service attributes null',
      'ORA-06512: at "SYS.DBMS_SERVICE_ERR", line 49',
      'ORA-06512: at "SYS.DBMS_SERVICE", line 414',
    ].join('\n'));
    expect(sys("EXEC dbms_service.modify_service('svc_m', goal => 7)")).toContain([
      'ORA-44316: invalid argument',
      'ORA-06512: at "SYS.DBMS_SERVICE_ERR", line 51',
      'ORA-06512: at "SYS.DBMS_SERVICE", line 406',
    ].join('\n'));
    expect(sys("EXEC dbms_service.create_service('svc_x', 'svc_x', failover_type => 'TRANSACTION')")).toContain([
      'ORA-44316: invalid argument',
      'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 79',
      'ORA-06512: at "SYS.DBMS_SERVICE", line 540',
      'ORA-06512: at "SYS.DBMS_SERVICE", line 329',
    ].join('\n'));
    expect(sys("EXEC dbms_service.modify_service('nosuch', goal => 1)")).toContain('ORA-44304: service nosuch does not exist');
    expect(sys("EXEC dbms_service.create_service('svc_x', 'svc_x', bogus => 1)")).toContain([
      'ERROR at line 1:',
      'ORA-06550: line 1, column 7:',
      "PLS-00306: wrong number or types of arguments in call to 'CREATE_SERVICE'",
      'ORA-06550: line 1, column 7:',
      'PL/SQL: Statement ignored',
    ].join('\n'));
    expect(sys("EXEC dbms_service.stop_service('svc_m', stop_option => 'TRANSACTIONAL')")).toContain(
      'ORA-44316: invalid argument\nORA-06512: at "SYS.DBMS_SERVICE_ERR", line 51\nORA-06512: at "SYS.DBMS_SERVICE", line 519');
    expect(sys("EXEC dbms_service.stop_service('svc_m', drain_timeout => -1)")).toContain(
      'ORA-01426: numeric overflow\nORA-06512: at "SYS.DBMS_SERVICE", line 85\nORA-06512: at "SYS.DBMS_SERVICE", line 512');
  });

  it('START_SERVICE et STOP_SERVICE ecrivent leurs lignes du journal d alerte', () => {
    sys("EXEC dbms_service.create_service('svc_a', 'net_a')");
    expect(alertAfter(() => sys("EXEC dbms_service.start_service('svc_a')"))).toMatch(/Started service svc_a\/net_a\/net_a$/m);
    expect(alertAfter(() => sys("EXEC dbms_service.stop_service('svc_a')"))).toMatch(/Stopped service svc_a$/m);
  });

  it('DISCONNECT_SESSION IMMEDIATE coupe les sessions du service', () => {
    sys("EXEC dbms_service.create_service('svc_m', 'svc_m')");
    sys("EXEC dbms_service.start_service('svc_m')");
    const victim = session(client, ['hr/hr@//10.0.0.2:1521/svc_m']);
    const target = sidSerialOf('HR');
    const alert = alertAfter(() => sys("EXEC dbms_service.disconnect_session('svc_m', dbms_service.immediate)"));
    expect(alert).toMatch(block(target, 'alter system disconnect session', 'KILL HARD SAFE DISCONNECT/-/-', USER_OWNER, 'ORA-0'));
    expect(victim.run('SELECT 1 FROM dual;')).toContain('ORA-03113: end-of-file on communication channel');
    victim.close();
  });

  it('STOP_SERVICE IMMEDIATE : HARD FORCE, ou NO_REPLAY avec replay => false ; l appelant est epargne', () => {
    sys("EXEC dbms_service.create_service('svc_m', 'svc_m')");
    sys("EXEC dbms_service.start_service('svc_m')");
    const victim = session(client, ['hr/hr@//10.0.0.2:1521/svc_m']);
    const target = sidSerialOf('HR');
    const caller = session(client, ['system/oracle@//10.0.0.2:1521/svc_m']);
    const alert = alertAfter(() => caller.run("EXEC dbms_service.stop_service('svc_m', stop_option => 'IMMEDIATE')"));
    expect(alert).toMatch(/Stopped service svc_m\n[\s\S]*Process termination requested/);
    expect(alert).toMatch(block(target, 'dbms_service.stop_service', 'KILL HARD FORCE -/-/-', USER_OWNER, 'ORA-0'));
    expect(alert).toMatch(/  Reason = dbms_service\.stop_service\n  Mode = KILL HARD FORCE -\/-\/-\n.*\n  Owner = N\/A\n  Result = ORA-27/);
    expect(victim.run('SELECT 1 FROM dual;')).toContain('ORA-03113');
    expect(caller.run('SELECT 1 FROM dual;')).not.toContain('ORA-');
    victim.close();
    caller.close();
    sys("EXEC dbms_service.start_service('svc_m')");
    const second = session(client, ['hr/hr@//10.0.0.2:1521/svc_m']);
    const alertNoReplay = alertAfter(() => sys("EXEC dbms_service.stop_service('svc_m', stop_option => 'IMMEDIATE', replay => false)"));
    expect(alertNoReplay).toMatch(/Mode = KILL SOFT -\/-\/NO_REPLAY/);
    expect(second.run('SELECT 1 FROM dual;')).toContain('ORA-00045');
    second.close();
  });

  it('drain_timeout : les sessions survivent au delai, puis SVCB les termine', () => {
    sys("EXEC dbms_service.create_service('svc_m', 'svc_m')");
    sys("EXEC dbms_service.start_service('svc_m')");
    const victim = session(client, ['hr/hr@//10.0.0.2:1521/svc_m']);
    sys("EXEC dbms_service.stop_service('svc_m', stop_option => 'IMMEDIATE', drain_timeout => 5)");
    expect(victim.run('SELECT 1 FROM dual;')).not.toContain('ORA-');
    const alert = alertAfter(() => clock.advance(5_500));
    expect(alert).toMatch(/  Requestor = SVCB \(orapid = (\d+), ospid = \1, inst = 1\)/);
    expect(alert).toMatch(/Mode = KILL HARD FORCE -\/-\/-/);
    expect(victim.run('SELECT 2 FROM dual;')).toContain('ORA-03113');
    victim.close();
    expect(sys("SELECT description FROM v$bgprocess WHERE name = 'SVCB';")).toContain('services background monitor');
  });

  it('drain_timeout sans IMMEDIATE ne termine personne', () => {
    sys("EXEC dbms_service.create_service('svc_m', 'svc_m')");
    sys("EXEC dbms_service.start_service('svc_m')");
    const victim = session(client, ['hr/hr@//10.0.0.2:1521/svc_m']);
    sys("EXEC dbms_service.stop_service('svc_m', drain_timeout => 3)");
    const alert = alertAfter(() => clock.advance(6_000));
    expect(alert).not.toMatch(/KILL SESSION/);
    expect(victim.run('SELECT 1 FROM dual;')).not.toContain('ORA-');
    victim.close();
  });

  it('TEMOIN — une session hors du service traverse STOP_SERVICE IMMEDIATE', () => {
    sys("EXEC dbms_service.create_service('svc_m', 'svc_m')");
    sys("EXEC dbms_service.start_service('svc_m')");
    const bystander = session(client, ['hr/hr@//10.0.0.2:1521/ORCL']);
    sys("EXEC dbms_service.stop_service('svc_m', stop_option => 'IMMEDIATE')");
    expect(bystander.run('SELECT 1 FROM dual;')).not.toContain('ORA-');
    bystander.close();
  });
});

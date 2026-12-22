/**
 * Les services d'une instance Oracle : `lsnrctl`, V$SERVICES, V$ACTIVE_SERVICES, DBA_SERVICES,
 * CDB_SERVICES, SYS_CONTEXT('USERENV','SERVICE_NAME') et V$SESSION.SERVICE_NAME repondent a la meme
 * question et doivent dire la meme chose. Mesure de reference : Oracle 19.3 (conteneur
 * doctorkirk/oracle-19c, non-CDB ORCLCDB) et Oracle 23ai Free (CDB FREE, PDB FREEPDB1), decembre 2026.
 *
 * MESURE avant correction, dans le simulateur :
 *  - `ALTER SYSTEM SET service_names='ORCL,extra_svc'` repondait `System altered.` et rien ne changeait :
 *    ni V$ACTIVE_SERVICES, ni DBA_SERVICES, ni `lsnrctl status` (Oracle 19c : les trois listent
 *    `extra_svc`, et le retirer l'arrete en le laissant dans DBA_SERVICES et V$SERVICES) ;
 *  - `DBMS_SERVICE` n'existait pas (PLS-00201), alors que la base le livre ;
 *  - `lsnrctl stop` retirait ORCL de V$ACTIVE_SERVICES (Oracle 19c : l'arret du listener ne touche
 *    pas aux services de l'instance) ;
 *  - SYS$BACKGROUND et SYS$USERS portaient un NETWORK_NAME egal a leur nom (Oracle : NULL), CON_ID
 *    valait 0 dans un CDB (Oracle : 1 pour la racine, le CON_ID de la PDB pour son service), ENABLED
 *    valait YES (Oracle : NO) et CDB_SERVICES n'existait pas (ORA-00942) ;
 *  - une session locale `/ as sysdba` annoncait le service `orcl` (Oracle : SYS$USERS, dans
 *    SYS_CONTEXT comme dans V$SESSION), et V$SESSION lisait un `orcl` ecrit en dur ailleurs ;
 *  - a NOMOUNT, V$ACTIVE_SERVICES etait vide (Oracle : SYS$BACKGROUND et SYS$USERS, et V$SERVICES
 *    connait deja ORCL).
 * Les textes et les piles ORA-06512 de DBMS_SERVICE sont ceux du 19c reel, a la ligne pres.
 *
 * Discriminee avec `git stash` de src/database et src/terminal : 11 des 12 cas tombent. Le cas qui
 * passe des deux cotes est NOMME : le temoin « le listener et V$ACTIVE_SERVICES annoncent ORCL et
 * ORCLPDB1 », qui prouve que le laboratoire demarre et que les deux vues etaient deja lisibles.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typeStatement } from '@/__tests__/support/sqlplusTyping';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

function lab(name = 'db1') {
  const server = new LinuxServer('linux-server', name, 100, 100);
  const sql = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  const run = (statement: string): string => typeStatement(sql, statement).join('\n');
  const shell = (command: string): string => server.executeShellCommandSync(command);
  const listenerServices = (): string[] =>
    [...shell('lsnrctl status').matchAll(/^Service "([^"]+)"/gm)].map((m) => m[1]);
  const column = (statement: string): string[] => {
    const lines = typeStatement(sql, statement);
    const rule = lines.findIndex((l) => /^-+(\s+-+)*$/.test(l));
    return lines.slice(rule + 1).map((l) => l.trim()).filter((l) => l !== '' && !/rows? selected/.test(l));
  };
  return { server, sql, run, shell, listenerServices, column };
}

describe('the listener and the service views read one registry', () => {
  it('witness: the listener and V$ACTIVE_SERVICES announce ORCL and ORCLPDB1', () => {
    const { listenerServices, column } = lab();
    expect(listenerServices()).toEqual(expect.arrayContaining(['ORCL', 'ORCLPDB1']));
    expect(column('select name from v$active_services order by 1;')).toEqual(expect.arrayContaining(['ORCL', 'ORCLPDB1']));
  });

  it('SYS$ services have no network name, root services sit in container 1 and the PDB service in its own', () => {
    const { run } = lab();
    run('set linesize 200');
    run('col name format a20');
    run('col net format a20');
    const out = run("select name, nvl(network_name, '-') net, con_id from v$active_services order by 1;");
    expect(out).toMatch(/^ORCL\s+ORCL\s+1$/m);
    expect(out).toMatch(/^ORCLPDB1\s+ORCLPDB1\s+3$/m);
    expect(out).toMatch(/^SYS\$BACKGROUND\s+-\s+1$/m);
    expect(out).toMatch(/^SYS\$USERS\s+-\s+1$/m);
  });

  it('DBA_SERVICES says ENABLED NO and CLB_GOAL LONG, and CDB_SERVICES lists every open container', () => {
    const { column } = lab();
    expect(column("select name || ':' || enabled || ':' || clb_goal || ':' || pdb from dba_services order by service_id;"))
      .toEqual(['SYS$BACKGROUND:NO:LONG:CDB$ROOT', 'SYS$USERS:NO:LONG:CDB$ROOT', 'ORCL:NO:LONG:CDB$ROOT']);
    expect(column("select con_id || ':' || name from cdb_services order by con_id, name;"))
      .toEqual(['1:ORCL', '1:SYS$BACKGROUND', '1:SYS$USERS', '3:ORCLPDB1']);
  });

  it('inside a PDB the views show only the services of that container', () => {
    const { run, column } = lab();
    run('alter session set container=ORCLPDB1;');
    expect(column('select name from v$active_services;')).toEqual(['ORCLPDB1']);
    expect(column('select name from dba_services;')).toEqual(['ORCLPDB1']);
  });

  it('a local bequeath session runs under SYS$USERS, in SYS_CONTEXT and in V$SESSION', () => {
    const { column } = lab();
    expect(column("select sys_context('userenv','service_name') from dual;")).toEqual(['SYS$USERS']);
    expect(column("select service_name from v$session where sid = sys_context('userenv','sid');")).toEqual(['SYS$USERS']);
  });

  it('stopping the listener leaves the instance services running', () => {
    const { shell, column } = lab();
    expect(shell('lsnrctl stop')).toMatch(/completed successfully/);
    expect(column('select name from v$active_services order by 1;')).toEqual(['ORCL', 'ORCLPDB1', 'SYS$BACKGROUND', 'SYS$USERS']);
  });

  it('at NOMOUNT only the SYS$ services run, and V$SERVICES already knows the database service', () => {
    const { run, column } = lab();
    run('shutdown immediate');
    run('startup nomount');
    expect(column('select name from v$active_services order by 1;')).toEqual(['SYS$BACKGROUND', 'SYS$USERS']);
    expect(column('select name from v$services order by 1;')).toEqual(['ORCL', 'SYS$BACKGROUND', 'SYS$USERS']);
  });
});

describe('service_names is evaluated', () => {
  it('a name added is defined, started and registered; a name removed is stopped but stays defined', () => {
    const { run, column, listenerServices } = lab();
    expect(run("alter system set service_names='ORCL,extra_svc' scope=memory;")).toMatch(/System altered/);
    expect(column('select name from v$active_services order by 1;')).toContain('extra_svc');
    expect(column('select name from dba_services order by 1;')).toContain('extra_svc');
    expect(listenerServices()).toContain('extra_svc');
    run("alter system set service_names='ORCL' scope=memory;");
    expect(column('select name from v$active_services order by 1;')).not.toContain('extra_svc');
    expect(listenerServices()).not.toContain('extra_svc');
    expect(column('select name from dba_services order by 1;')).toContain('extra_svc');
    expect(column('select name from v$services order by 1;')).toContain('extra_svc');
  });
});

describe('DBMS_SERVICE drives the same registry', () => {
  it('create defines, start registers, stop deregisters but V$SERVICES keeps it, delete forgets it', () => {
    const { run, column, listenerServices } = lab();
    expect(run("exec dbms_service.create_service('reporting','reporting')")).toMatch(/PL\/SQL procedure successfully completed/);
    expect(column('select name from dba_services order by 1;')).toContain('reporting');
    expect(column('select name from v$services order by 1;')).not.toContain('reporting');
    run("exec dbms_service.start_service('REPORTING')");
    expect(column('select name from v$active_services order by 1;')).toContain('reporting');
    expect(listenerServices()).toContain('reporting');
    run("exec dbms_service.stop_service('reporting')");
    expect(column('select name from v$active_services order by 1;')).not.toContain('reporting');
    expect(listenerServices()).not.toContain('reporting');
    expect(column('select name from v$services order by 1;')).toContain('reporting');
    run("exec dbms_service.delete_service('reporting')");
    expect(column('select name from v$services order by 1;')).not.toContain('reporting');
    expect(column('select name from dba_services order by 1;')).not.toContain('reporting');
  });

  it('refuses in the words and with the stacks of Oracle 19c', () => {
    const { run } = lab();
    run("exec dbms_service.create_service('reporting','reporting')");
    run("exec dbms_service.start_service('reporting')");
    expect(run("exec dbms_service.start_service('reporting')")).toContain([
      'ORA-44305: service reporting is running',
      'ORA-06512: at "SYS.DBMS_SYS_ERROR", line 86',
      'ORA-06512: at "SYS.DBMS_SERVICE_ERR", line 26',
      'ORA-06512: at "SYS.DBMS_SERVICE", line 486',
      'ORA-06512: at line 1',
    ].join('\n'));
    expect(run("exec dbms_service.delete_service('reporting')")).toContain([
      'ORA-44305: service reporting is running',
      'ORA-06512: at "SYS.DBMS_SERVICE", line 68',
      'ORA-06512: at "SYS.DBMS_SERVICE", line 458',
    ].join('\n'));
    expect(run("exec dbms_service.create_service('reporting','reporting')")).toMatch(/ORA-44303: service name exists\nORA-06512: at "SYS.DBMS_SERVICE_ERR", line 21/);
    run("exec dbms_service.stop_service('reporting')");
    expect(run("exec dbms_service.stop_service('reporting')")).toMatch(/ORA-44311: service reporting not running\nORA-06512: at "SYS.DBMS_SYS_ERROR", line 86\nORA-06512: at "SYS.DBMS_SERVICE_ERR", line 40/);
    expect(run("exec dbms_service.start_service('nosuch')")).toMatch(/ORA-44304: service nosuch does not exist\nORA-06512: at "SYS.DBMS_SYS_ERROR", line 86\nORA-06512: at "SYS.DBMS_SERVICE_ERR", line 23/);
    expect(run("exec dbms_service.stop_service('ORCL')")).toMatch(/ORA-44793: cannot stop internal services\nORA-06512: at "SYS.DBMS_SERVICE_ERR", line 95\nORA-06512: at "SYS.DBMS_SERVICE", line 519/);
    expect(run("exec dbms_service.create_service('','n1')")).toMatch(/ORA-44301: NULL service name is not permitted/);
    expect(run("exec dbms_service.create_service('svc2','')")).toMatch(/ORA-44302: NULL network name is not permitted/);
    expect(run(`exec dbms_service.create_service('${'s'.repeat(65)}','n1')`)).toMatch(/ORA-44306: service name exceeds maximum length of 64/);
    expect(run("exec dbms_service.create_service('dup1','orcl')")).toMatch(/ORA-44314: network name already exists/);
    expect(run("exec dbms_service.stop_service('SYS$USERS')")).toMatch(/PL\/SQL procedure successfully completed/);
    expect(run("exec dbms_service.start_service('ORCL')")).toMatch(/PL\/SQL procedure successfully completed/);
  });

  it('a client connecting through the listener runs under the service, named as it was created', () => {
    const { run, column } = lab();
    run("exec dbms_service.create_service('reporting','reporting')");
    run("exec dbms_service.start_service('reporting')");
    expect(run('connect system/oracle@//localhost:1521/REPORTING')).toMatch(/Connected/);
    expect(column("select sys_context('userenv','service_name') from dual;")).toEqual(['reporting']);
    expect(column("select service_name from v$session where sid = sys_context('userenv','sid');")).toEqual(['reporting']);
  });

  it('a service created in the dictionary survives an export and an import, not started', async () => {
    const { server, run } = lab('S1');
    run("exec dbms_service.create_service('reporting','reporting')");
    run("exec dbms_service.start_service('reporting')");
    const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const reopened = await importTopology(json);
    const back = [...reopened.deviceInstances.values()].find((d) => d.getName() === 'S1')!;
    const services = getOracleDatabase(back.getId()).instance.databaseServices;
    expect(services.dictionaryServices().map((s) => s.name)).toContain('reporting');
    expect(services.runningServices().map((s) => s.name)).not.toContain('reporting');
  });
});

/**
 * Application contexts against a real Oracle 19c (19.3, non-CDB ORCLCDB in a throwaway container), every statement typed in SQL*Plus as SYS
 * or as a user ZC owning the trusted package CTXPKG and an untrusted package OTHER:
 *   CREATE [OR REPLACE] CONTEXT ns USING [schema.]unit [INITIALIZED EXTERNALLY|GLOBALLY | ACCESSED GLOBALLY] answers "Context created.";
 *   without CREATE ANY CONTEXT ORA-01031, on a taken name or USERENV ORA-00955, both starred at column 0; a SYS_ prefix ORA-28265; INITIALIZED
 *   GLOBALLY without USING ORA-02012 starred under INITIALIZED; a quoted name keeps its case; DROP CONTEXT "Context dropped.", on an unknown
 *   name ORA-04043 "object NS does not exist". DBA_CONTEXT gives TYPE ACCESSED LOCALLY / ACCESSED GLOBALLY / INITIALIZED EXTERNALLY,
 *   ORIGIN_CON_ID 0, TRACKING YES, and the 18 namespaces 19c ships (DBFS_CONTEXT, REGISTRY$CTX, …); DBA_OBJECTS lists each context under
 *   OWNER SYS, OBJECT_TYPE CONTEXT, NAMESPACE 21 (ORACLE_MAINTAINED Y for the shipped ones, N for a user's), and never USERENV.
 *   DBMS_SESSION.SET_CONTEXT, CLEAR_CONTEXT and CLEAR_ALL_CONTEXT succeed only from the unit the context names: from an anonymous block, from
 *   another package or on an unknown namespace they raise ORA-01031 with ORA-06512 at "SYS.DBMS_SESSION" line 141 / 155 / 237, then the
 *   calling package at the line of the call, then the block. Namespace and attribute are uppercased, a NULL value keeps its row, and
 *   CLEAR_CONTEXT takes (NAMESPACE, CLIENT_ID, ATTRIBUTE) in that order (DBA_ARGUMENTS). V$CONTEXT shows the current session's local values,
 *   CON_ID 0, and is gone at reconnect; V$GLOBALCONTEXT shows the values of ACCESSED GLOBALLY contexts with USERNAME and CLIENT_IDENTIFIER,
 *   which survive reconnect and are visible only to the matching user and client identifier; ALL_CONTEXT lists NAMESPACE, SCHEMA, PACKAGE of
 *   the namespaces holding a local value in the session; neither V$ view is visible to a user without a grant (ORA-00942); there is no
 *   V$SESSION_CONTEXT; SYS_CONTEXT on an unknown namespace is NULL, and a value set before DROP CONTEXT is still read after it.
 * A context is a dictionary object, so a lab exported with one and reopened has it again, and a dropped shipped one stays dropped.
 * The order of V$CONTEXT rows is a hash order in Oracle and is not reproduced (insertion order); the probe reads rows by filter.
 * Discriminated with git stash: 29 of the 32 cases fail before the change (CREATE CONTEXT did not parse, SET_CONTEXT was accepted from any
 * caller, values lived in an invented V$SESSION_CONTEXT, a PL/SQL variable reached a built-in package as its own name, a built-in
 * failure inside a stored unit was reported at the unit's first line). Three pass either way: SYS_CONTEXT on an unknown namespace is NULL
 * (witness), USERENV has no DBA_CONTEXT row (non-regression), and a non-DBA reading V$CONTEXT gets ORA-00942 (the view did not exist).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { typeLines, typed } from '../../support/sqlplusTyping';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

function sysdba(name: string): SqlPlusSubShell {
  const host = new LinuxServer('linux-server', name, 0, 0);
  return SqlPlusSubShell.create(host, ['/', 'as', 'sysdba']).subShell;
}

const run = (sh: SqlPlusSubShell, sql: string): string => typed(sh, sql);

function lab(name: string): SqlPlusSubShell {
  const sh = sysdba(name);
  run(sh, 'create user zc identified by zc;');
  run(sh, 'grant create session, create procedure to zc;');
  run(sh, 'create context zc_ctx using zc.ctxpkg;');
  run(sh, 'create context zc_glob using zc.ctxpkg accessed globally;');
  run(sh, 'connect zc/zc');
  typeLines(sh, `create or replace package ctxpkg as
  procedure s(a varchar2, v varchar2);
  procedure g(a varchar2, v varchar2, u varchar2, c varchar2);
  procedure c(a varchar2);
  procedure ca;
end;
/`);
  typeLines(sh, `create or replace package body ctxpkg as
  procedure s(a varchar2, v varchar2) is begin dbms_session.set_context('zc_ctx', a, v); end;
  procedure g(a varchar2, v varchar2, u varchar2, c varchar2) is begin dbms_session.set_context('zc_glob', a, v, u, c); end;
  procedure c(a varchar2) is begin dbms_session.clear_context('zc_ctx', null, a); end;
  procedure ca is begin dbms_session.clear_all_context('zc_ctx'); end;
end;
/`);
  typeLines(sh, `create or replace package other as
  procedure s;
end;
/`);
  typeLines(sh, `create or replace package body other as
procedure s is
begin
  dbms_session.set_context('zc_ctx', 'x', '1');
end;
end;
/`);
  return sh;
}

const starColumn = (out: string): number => out.split('\n').find(line => /^\s*\*\s*$/.test(line))?.indexOf('*') ?? -1;

describe('CREATE / DROP CONTEXT', () => {
  it('#1 CREATE CONTEXT registers the namespace with its trusted unit and type', () => {
    const sh = sysdba('ac-1');
    expect(run(sh, 'create context zc_ctx using zc.ctxpkg;')).toContain('Context created.');
    expect(run(sh, 'create context zc_glob using zc.ctxpkg accessed globally;')).toContain('Context created.');
    expect(run(sh, 'create context zc_ext using zc.ctxpkg initialized externally;')).toContain('Context created.');
    run(sh, 'set linesize 200');
    run(sh, 'col namespace format a10');
    run(sh, 'col schema format a6');
    run(sh, 'col package format a8');
    const out = run(sh, "select namespace, schema, package, type, origin_con_id, tracking from dba_context where namespace like 'ZC%' order by 1;");
    expect(out).toMatch(/ZC_CTX\s+ZC\s+CTXPKG\s+ACCESSED LOCALLY\s+0 YES/);
    expect(out).toMatch(/ZC_EXT\s+ZC\s+CTXPKG\s+INITIALIZED EXTERNALLY\s+0 YES/);
    expect(out).toMatch(/ZC_GLOB\s+ZC\s+CTXPKG\s+ACCESSED GLOBALLY\s+0 YES/);
    sh.dispose();
  });

  it('#2 a name already taken, or USERENV, answers ORA-00955 starred at column 0', () => {
    const sh = sysdba('ac-2');
    run(sh, 'create context zc_ctx using zc.ctxpkg;');
    const taken = run(sh, 'create context zc_ctx using zc.ctxpkg;');
    expect(taken).toContain('ORA-00955: name is already used by an existing object');
    expect(starColumn(taken)).toBe(0);
    expect(run(sh, 'create context userenv using zc.ctxpkg;')).toContain('ORA-00955');
    expect(run(sh, 'create or replace context zc_ctx using zc.other;')).toContain('Context created.');
    sh.dispose();
  });

  it("#3 a SYS_ namespace answers ORA-28265", () => {
    const sh = sysdba('ac-3');
    expect(run(sh, 'create context sys_session_roles using zc.ctxpkg;')).toContain("ORA-28265: Namespace beginning with 'SYS_' is not allowed.");
    sh.dispose();
  });

  it('#4 INITIALIZED GLOBALLY without USING answers ORA-02012 under INITIALIZED', () => {
    const sh = sysdba('ac-4');
    const out = run(sh, 'create context zc_ext2 initialized globally;');
    expect(out).toContain('ORA-02012: missing USING keyword');
    expect(starColumn(out)).toBe('create context zc_ext2 '.length);
    sh.dispose();
  });

  it('#5 a quoted namespace keeps its case', () => {
    const sh = sysdba('ac-5');
    run(sh, 'create context "zc_q" using zc.ctxpkg;');
    expect(run(sh, "select namespace from dba_context where namespace = 'zc_q';")).toMatch(/^zc_q$/m);
    sh.dispose();
  });

  it('#6 without CREATE ANY CONTEXT the statement answers ORA-01031 starred at column 0', () => {
    const sh = lab('ac-6');
    const out = run(sh, 'create context zz2 using zc.ctxpkg;');
    expect(out).toContain('ORA-01031: insufficient privileges');
    expect(starColumn(out)).toBe(0);
    sh.dispose();
  });

  it('#7 DROP CONTEXT answers Context dropped., then ORA-04043 on a name that no longer exists', () => {
    const sh = sysdba('ac-7');
    run(sh, 'create context zc_ext using zc.ctxpkg initialized externally;');
    expect(run(sh, 'drop context zc_ext;')).toContain('Context dropped.');
    const again = run(sh, 'drop context zc_ext;');
    expect(again).toContain('ORA-04043: object ZC_EXT does not exist');
    expect(starColumn(again)).toBe(0);
    sh.dispose();
  });

  it('#8 DBA_CONTEXT carries the namespaces 19c ships, and DBA_OBJECTS lists contexts as SYS objects of namespace 21', () => {
    const sh = sysdba('ac-8');
    run(sh, 'create context zc_ctx using zc.ctxpkg;');
    run(sh, 'set linesize 200');
    run(sh, 'col object_name format a20');
    expect(run(sh, "select namespace, schema from dba_context where namespace = 'DBFS_CONTEXT';")).toMatch(/DBFS_CONTEXT\s*\n?\s*SYS/);
    const objects = run(sh, "select object_name, owner, namespace, oracle_maintained from dba_objects where object_type = 'CONTEXT' and object_name in ('ZC_CTX', 'DBFS_CONTEXT', 'USERENV') order by 1;");
    expect(objects).toMatch(/DBFS_CONTEXT\s+SYS\s+21 Y/);
    expect(objects).toMatch(/ZC_CTX\s+SYS\s+21 N/);
    expect(objects).not.toMatch(/USERENV/);
    sh.dispose();
  });

  it('#9 USERENV is built in and has no DBA_CONTEXT row', () => {
    const sh = sysdba('ac-9');
    expect(run(sh, "select count(*) n from dba_context where namespace = 'USERENV';")).toMatch(/^\s+0$/m);
    sh.dispose();
  });
});

describe('DBMS_SESSION and the trusted unit', () => {
  it('#10 the trusted package sets a local value that SYS_CONTEXT and V$CONTEXT read, attribute uppercased', () => {
    const sh = lab('ac-10');
    run(sh, "exec ctxpkg.s('Color','red')");
    expect(run(sh, "select sys_context('zc_ctx','color') c from dual;")).toMatch(/^red$/m);
    run(sh, 'connect / as sysdba');
    run(sh, 'grant select on v_$context to zc;');
    run(sh, 'connect zc/zc');
    run(sh, "exec ctxpkg.s('Color','red')");
    expect(run(sh, "select attribute, value from v$context where namespace = 'ZC_CTX';")).toMatch(/COLOR\s+red/);
    sh.dispose();
  });

  it('#11 SET_CONTEXT from an anonymous block raises ORA-01031 at SYS.DBMS_SESSION line 141', () => {
    const sh = lab('ac-11');
    const out = run(sh, "exec dbms_session.set_context('zc_ctx','a','1')");
    expect(out).toContain('ORA-01031: insufficient privileges\nORA-06512: at "SYS.DBMS_SESSION", line 141\nORA-06512: at line 1');
    sh.dispose();
  });

  it('#12 SET_CONTEXT from another package is refused and the stack names that package at the line of the call', () => {
    const sh = lab('ac-12');
    const out = run(sh, 'exec other.s');
    expect(out).toContain('ORA-01031: insufficient privileges\nORA-06512: at "SYS.DBMS_SESSION", line 141\nORA-06512: at "ZC.OTHER", line 4\nORA-06512: at line 1');
    sh.dispose();
  });

  it('#13 SET_CONTEXT on a namespace that does not exist is refused the same way', () => {
    const sh = lab('ac-13');
    expect(run(sh, "exec dbms_session.set_context('no_such_ctx','a','1')")).toContain('ORA-06512: at "SYS.DBMS_SESSION", line 141');
    sh.dispose();
  });

  it('#14 CLEAR_CONTEXT and CLEAR_ALL_CONTEXT from an anonymous block fail at lines 155 and 237', () => {
    const sh = lab('ac-14');
    expect(run(sh, "exec dbms_session.clear_context('zc_ctx', null, 'a')")).toContain('ORA-06512: at "SYS.DBMS_SESSION", line 155');
    expect(run(sh, "exec dbms_session.clear_all_context('zc_ctx')")).toContain('ORA-06512: at "SYS.DBMS_SESSION", line 237');
    sh.dispose();
  });

  it('#15 the refusal inside a multi-line block names the line of the call', () => {
    const sh = lab('ac-15');
    const out = typeLines(sh, `begin
  null;
  dbms_session.set_context('zc_ctx','a','1');
end;
/`).join('\n');
    expect(out).toContain('ORA-06512: at "SYS.DBMS_SESSION", line 141\nORA-06512: at line 3');
    sh.dispose();
  });

  it('#16 a NULL value keeps its row in V$CONTEXT', () => {
    const sh = lab('ac-16');
    run(sh, 'connect / as sysdba');
    run(sh, 'grant select on v_$context to zc;');
    run(sh, 'connect zc/zc');
    run(sh, "exec ctxpkg.s('empty', null)");
    expect(run(sh, "select attribute, nvl(value, '<null>') v, con_id from v$context where namespace = 'ZC_CTX';")).toMatch(/EMPTY\s+<null>\s+0/);
    sh.dispose();
  });

  it('#17 CLEAR_CONTEXT takes (namespace, client_id, attribute) and removes only that attribute', () => {
    const sh = lab('ac-17');
    run(sh, "exec ctxpkg.s('color','red')");
    run(sh, "exec ctxpkg.s('size','big')");
    run(sh, "exec ctxpkg.c('color')");
    expect(run(sh, "select nvl(sys_context('zc_ctx','color'), '<gone>') c, sys_context('zc_ctx','size') s from dual;")).toMatch(/<gone>\s+big/);
    sh.dispose();
  });

  it('#18 CLEAR_ALL_CONTEXT empties the namespace', () => {
    const sh = lab('ac-18');
    run(sh, "exec ctxpkg.s('color','red')");
    run(sh, "exec ctxpkg.s('size','big')");
    run(sh, 'exec ctxpkg.ca');
    expect(run(sh, 'select count(*) n from all_context;')).toMatch(/^\s+0$/m);
    sh.dispose();
  });

  it('#19 a PL/SQL variable reaches the built-in package as its value', () => {
    const sh = sysdba('ac-19');
    typeLines(sh, `declare n varchar2(10) := 'xyz';
begin
  dbms_session.set_identifier(n);
end;
/`);
    expect(run(sh, "select sys_context('userenv','client_identifier') c from dual;")).toMatch(/^xyz$/m);
    sh.dispose();
  });
});

describe('local and global values', () => {
  it('#20 a local value is gone at reconnect, ALL_CONTEXT with it', () => {
    const sh = lab('ac-20');
    run(sh, "exec ctxpkg.s('color','red')");
    expect(run(sh, 'select namespace, schema, package from all_context;')).toMatch(/ZC_CTX\s+ZC\s+CTXPKG/);
    run(sh, 'connect zc/zc');
    expect(run(sh, "select nvl(sys_context('zc_ctx','color'), '<gone>') c from dual;")).toMatch(/<gone>/);
    expect(run(sh, 'select * from all_context;')).toContain('no rows selected');
    sh.dispose();
  });

  it('#21 a global value survives reconnect and appears in V$GLOBALCONTEXT, not in V$CONTEXT nor ALL_CONTEXT', () => {
    const sh = lab('ac-21');
    run(sh, "exec ctxpkg.g('tier','gold', null, null)");
    expect(run(sh, 'select * from all_context;')).toContain('no rows selected');
    run(sh, 'connect zc/zc');
    expect(run(sh, "select sys_context('zc_glob','tier') t from dual;")).toMatch(/^gold$/m);
    run(sh, 'connect / as sysdba');
    run(sh, 'set linesize 200');
    run(sh, 'col namespace format a8');
    run(sh, 'col attribute format a6');
    run(sh, 'col value format a6');
    run(sh, 'col username format a6');
    expect(run(sh, "select namespace, attribute, value, nvl(username, '-') u, nvl(client_identifier, '-') c, con_id from v$globalcontext;")).toMatch(/ZC_GLOB\s+TIER\s+gold\s+-\s+-\s+0/);
    expect(run(sh, "select count(*) n from v$context where namespace = 'ZC_GLOB';")).toMatch(/^\s+0$/m);
    sh.dispose();
  });

  it('#22 a global value set for a user is visible to that user only', () => {
    const sh = lab('ac-22');
    run(sh, "exec ctxpkg.g('tier','gold', 'scott', null)");
    expect(run(sh, "select nvl(sys_context('zc_glob','tier'), '<hidden>') t from dual;")).toMatch(/<hidden>/);
    run(sh, "exec ctxpkg.g('tier','silver', 'zc', null)");
    expect(run(sh, "select sys_context('zc_glob','tier') t from dual;")).toMatch(/^silver$/m);
    run(sh, 'connect / as sysdba');
    expect(run(sh, "select username from v$globalcontext where value = 'gold';")).toMatch(/^SCOTT$/m);
    sh.dispose();
  });

  it('#23 a global value set for a client identifier is visible once the session carries it', () => {
    const sh = lab('ac-23');
    run(sh, "exec ctxpkg.g('tier','gold', null, 'app42')");
    expect(run(sh, "select nvl(sys_context('zc_glob','tier'), '<hidden>') t from dual;")).toMatch(/<hidden>/);
    run(sh, "exec dbms_session.set_identifier('app42')");
    expect(run(sh, "select sys_context('zc_glob','tier') t from dual;")).toMatch(/^gold$/m);
    sh.dispose();
  });

  it('#24 the V$ views are not visible to a user without a grant', () => {
    const sh = lab('ac-24');
    expect(run(sh, 'select * from v$context;')).toContain('ORA-00942: table or view does not exist');
    expect(run(sh, 'select * from v$globalcontext;')).toContain('ORA-00942: table or view does not exist');
    sh.dispose();
  });

  it('#25 there is no V$SESSION_CONTEXT', () => {
    const sh = sysdba('ac-25');
    expect(run(sh, 'select * from v$session_context;')).toContain('ORA-00942: table or view does not exist');
    sh.dispose();
  });

  it('#26 SYS_CONTEXT on an unknown namespace is NULL', () => {
    const sh = sysdba('ac-26');
    expect(run(sh, "select nvl(sys_context('no_such_ctx','a'), '<null>') v from dual;")).toMatch(/<null>/);
    sh.dispose();
  });

  it('#27 a value set before DROP CONTEXT is still read after it', () => {
    const sh = lab('ac-27');
    run(sh, 'connect / as sysdba');
    run(sh, 'grant drop any context to zc;');
    run(sh, 'connect zc/zc');
    run(sh, "exec ctxpkg.s('color','red')");
    expect(run(sh, 'drop context zc_ctx;')).toContain('Context dropped.');
    expect(run(sh, "select sys_context('zc_ctx','color') c from dual;")).toMatch(/^red$/m);
    sh.dispose();
  });

  it('#28 DESC V$CONTEXT and V$GLOBALCONTEXT give the dictionary types', () => {
    const sh = sysdba('ac-28');
    const context = run(sh, 'desc v$context');
    expect(context).toMatch(/NAMESPACE\s+VARCHAR2\(128\)/);
    expect(context).toMatch(/VALUE\s+VARCHAR2\(4000\)/);
    expect(context).toMatch(/CON_ID\s+NUMBER/);
    expect(run(sh, 'desc v$globalcontext')).toMatch(/CLIENT_IDENTIFIER\s+VARCHAR2\(65\)/);
    sh.dispose();
  });

  it('#29 DBA_ARGUMENTS order of CLEAR_CONTEXT is honoured by named notation', () => {
    const sh = lab('ac-29');
    typeLines(sh, `create or replace package body ctxpkg as
  procedure s(a varchar2, v varchar2) is begin dbms_session.set_context('zc_ctx', a, v); end;
  procedure g(a varchar2, v varchar2, u varchar2, c varchar2) is begin dbms_session.set_context('zc_glob', a, v, u, c); end;
  procedure c(a varchar2) is begin dbms_session.clear_context('zc_ctx', attribute => a); end;
  procedure ca is begin dbms_session.clear_all_context('zc_ctx'); end;
end;
/`);
    run(sh, "exec ctxpkg.s('color','red')");
    run(sh, "exec ctxpkg.s('size','big')");
    run(sh, "exec ctxpkg.c('size')");
    expect(run(sh, "select sys_context('zc_ctx','color') || '/' || nvl(sys_context('zc_ctx','size'), '<gone>') v from dual;")).toMatch(/red\/<gone>/);
    sh.dispose();
  });

  it('#30 the trusted unit may be named without a schema: it defaults to the creator', () => {
    const sh = sysdba('ac-30');
    run(sh, 'create context zz3 using ctxpkg;');
    expect(run(sh, "select schema from dba_context where namespace = 'ZZ3';")).toMatch(/^SYS$/m);
    sh.dispose();
  });

  it('#31 a context created then dropped leaves DBA_OBJECTS', () => {
    const sh = sysdba('ac-31');
    run(sh, 'create context zz4 using zc.ctxpkg;');
    expect(run(sh, "select count(*) n from dba_objects where object_name = 'ZZ4' and object_type = 'CONTEXT';")).toMatch(/^\s+1$/m);
    run(sh, 'drop context zz4;');
    expect(run(sh, "select count(*) n from dba_objects where object_name = 'ZZ4' and object_type = 'CONTEXT';")).toMatch(/^\s+0$/m);
    sh.dispose();
  });

  it('#32 an exported lab reopens with its contexts, and a dropped shipped one stays dropped', async () => {
    const server = new LinuxServer('linux-server', 'S1', 0, 0);
    const sh = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
    run(sh, 'create context zc_glob using zc.ctxpkg accessed globally;');
    run(sh, 'drop context dbfs_context;');
    sh.dispose();
    const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const reopened = await importTopology(json);
    const back = [...reopened.deviceInstances.values()].find(device => device.getName() === 'S1')!;
    const contexts = getOracleDatabase(back.getId()).catalog.applicationContexts;
    expect(contexts.find('ZC_GLOB')).toMatchObject({ schema: 'ZC', package: 'CTXPKG', type: 'ACCESSED GLOBALLY', oracleMaintained: false });
    expect(contexts.find('DBFS_CONTEXT')).toBeUndefined();
    expect(contexts.find('REGISTRY$CTX')).toMatchObject({ oracleMaintained: true });
  });
});

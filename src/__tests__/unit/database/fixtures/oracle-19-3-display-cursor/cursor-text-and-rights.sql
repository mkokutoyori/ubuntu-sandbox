set lines 140 pages 0 feedback off
set tab off
create table vt(x number constraint vtpk primary key, y varchar2(20));
insert into vt select level, 'a' from dual connect by level<=100;
commit;
select /* b b b b b  b b b b b b b b b b b b b b b b b b b b b b b  wwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b b b b b b b b b b b b b b b  wwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b b b b b b b b b b b b b  wwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b b b b b b b b b b b  wwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b b b b b b b b b  wwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b b b b b b b  wwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b b b b b  wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b b b  wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b b b  wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b b b  wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b b b  wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b  b  wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b b b wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b b b wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
select /* b wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww */ x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor) where rownum<5;
explain plan for select x from vt where x=1;
select '['||plan_table_output||']' p from table(dbms_xplan.display);
select '['||plan_table_output||']' p from table(dbms_xplan.display(null,'zz'));
select '['||plan_table_output||']' p from table(dbms_xplan.display(null,null,'ZORG'));
select '['||plan_table_output||']' p from table(dbms_xplan.display('NOPE'));
select '['||plan_table_output||']' p from table(dbms_xplan.display(format=>'BASIC'));
exec null
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor);
create table vz(a number);
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor);
create user zcur identified by z;
grant create session, create table to zcur;
alter user zcur quota unlimited on users;
connect zcur/z
set feedback off pages 0 tab off lines 140
select 1 from dual;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor);
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor('zzzzzzzzzzzzz'));
connect / as sysdba
grant select on v_$session to zcur;
connect zcur/z
set feedback off pages 0 tab off lines 140
select 1 from dual;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor);
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor('zzzzzzzzzzzzz'));
connect / as sysdba
grant select on v_$sql to zcur;
connect zcur/z
set feedback off pages 0 tab off lines 140
select 1 from dual;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor);
connect / as sysdba
revoke select on v_$sql from zcur;
grant select on v_$sql_plan to zcur;
connect zcur/z
set feedback off pages 0 tab off lines 140
select 1 from dual;
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor);
connect / as sysdba
revoke select on v_$session from zcur;
grant select on v_$sql to zcur;
connect zcur/z
set feedback off pages 0 tab off lines 140
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor('zzzzzzzzzzzzz'));
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor('zzzzzzzzzzzzz',0,'ZORG'));
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor(nope=>1));
select '['||plan_table_output||']' p from table(dbms_xplan.display_cursor('zzzzzzzzzzzzz','a'));
connect / as sysdba
set feedback off pages 0 tab off lines 140
drop user zcur cascade;
drop table vz;
drop table vt;

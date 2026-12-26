set lines 200 pages 200 tab off long 3000 longchunksize 3000 serveroutput on
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, select any dictionary to zcu;
connect zcu/Zcu_12345
set serveroutput on
create table t (id number constraint t_pk primary key, n varchar2(10), d date);
@?/rdbms/admin/utlxplan
declare
 procedure tryit(c varchar2) is
 begin
  execute immediate 'explain plan for select * from t';
  dbms_output.put_line(c||' fine');
 exception when others then dbms_output.put_line(c||' '||sqlerrm);
 end;
begin
 for c in (select column_name n, column_id from user_tab_columns where table_name = 'PLAN_TABLE' order by column_id) loop
  execute immediate 'alter table plan_table rename column '||c.n||' to zz';
  tryit(c.n);
  execute immediate 'alter table plan_table rename column zz to '||c.n;
 end loop;
end;
/
alter table plan_table drop column operation;
explain plan for delete from t;
explain plan set statement_id = 'a' for delete from t;
explain plan for select n, d from t;
explain plan for insert into t (id) values (1);
drop table plan_table purge;
rollback;
set autotrace traceonly explain
select n from t;
set autotrace off
select count(*) from plan_table;
select count(*) from v$transaction t, v$session s where s.taddr = t.addr and s.sid = sys_context('userenv','sid');
explain plan for select * from nowhere;
select count(*) from plan_table;
explain plan for select * from t;
select * from table(dbms_xplan.display);
exec dbms_stats.gather_table_stats(user, 'T')
select * from table(dbms_xplan.display);
delete from plan_table;
alter session set current_schema = sys;
explain plan for select * from zcu.t;
select count(*) from sys.plan_table$;
connect / as sysdba
create user zcv identified by "Zcu_12345";
grant create session to zcv;
connect zcv/Zcu_12345
explain plan for select * from dual;
select operation from plan_table;
insert into sys.plan_table$ (id) values (3);
drop table plan_table;
drop table sys.plan_table$;
alter table sys.plan_table$ add (z number);
connect / as sysdba
drop user zcu cascade;
drop user zcv cascade;

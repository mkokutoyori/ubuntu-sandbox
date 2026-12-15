set feedback off linesize 200 tab off pagesize 100
col sql_text format a120
create table t88s (n number, s varchar2(10));
create table o88s (k varchar2(10), a varchar2(13), b varchar2(13));
insert into t88s values (1, 'a');
declare
  v varchar2(10) := 'a';
begin
  insert into o88s select 'in1', sql_id, prev_sql_id from v$session where sid = sys_context('userenv','sid');
  update t88s set n = n + 1 where s = v;
  insert into o88s select 'in2', sql_id, prev_sql_id from v$session where sid = sys_context('userenv','sid');
end;
/
select sql_id, prev_sql_id from v$session where sid = sys_context('userenv','sid');
select k, a, b from o88s order by k;
select sql_id, sql_text from v$sql where sql_id in (select a from o88s union select b from o88s) order by sql_text;
drop table o88s purge;
drop table t88s purge;
exit

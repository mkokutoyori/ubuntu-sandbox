set feedback off linesize 200 tab off pagesize 100
col sql_text format a120
create table t88v (n number, s varchar2(10));
insert into t88v values (1, 'a') /* top-level */;
select   count(*)
  from t88v  -- kept
 where s = 'a';
begin null; /* the block */ end;
/
select sql_id, executions, sql_text from v$sql where upper(sql_text) like '%T88V%' and sql_text not like '%v$sql%' and sql_text not like 'create%' and sql_text not like '%OPT_DYN_SAMP%' order by sql_text;
drop table t88v purge;
exit

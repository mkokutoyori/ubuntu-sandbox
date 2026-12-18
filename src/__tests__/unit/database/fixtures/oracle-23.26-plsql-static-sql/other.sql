set feedback off linesize 200 tab off pagesize 100
col sql_text format a120
create table t88o (n number, s varchar2(10));
variable x varchar2(10)
exec :x := 'a'
declare
  v varchar2(10) := 'a'; r number; q varchar2(10); c number;
begin
  insert into t88o (n, s) values (3, v) returning n into r;
  update t88o set n = n + 1 where s = v returning n, s into r, q;
  savepoint sp88o;
  rollback to sp88o;
  commit;
  execute immediate 'select count(*) from t88o where s = :x /* dynamic */' into c using v;
  lock table t88o in share mode;
  select count(*) into c from t88o where s = :x;
end;
/
select sql_id, sql_text from v$sql where (upper(sql_text) like '%T88O%' or upper(sql_text) like '%SP88O%' or sql_text in ('COMMIT', 'commit')) and sql_text not like '%v$sql%' and sql_text not like 'create%' and sql_text not like 'declare%' and sql_text not like '%OPT_DYN_SAMP%' and sql_text not like 'LOCK TABLE "%' order by sql_text;
drop table t88o purge;
exit

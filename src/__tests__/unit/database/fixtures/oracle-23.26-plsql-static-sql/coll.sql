set feedback off linesize 200 tab off pagesize 100
col sql_text format a120
create table t88q (n number, s varchar2(10));
declare
  type nums is table of number index by pls_integer;
  a nums; b nums; c number; i pls_integer := 1;
begin
  a(1) := 1; a(2) := 2;
  forall j in 1 .. a.count insert into t88q (n, s) values (a(j), 'f');
  select count(*) into c from t88q where n = a(2) and s = 'f';
  select count(*) into c from t88q where n = a(i) and s = 'g';
  update t88q set n = n + 1 where s = 'f' returning n bulk collect into b;
  delete from t88q where s = 'f' and n = 2 return n into c;
end;
/
select distinct sql_id, sql_text from v$sql where upper(sql_text) like '%T88Q%' and sql_text not like '%v$sql%' and sql_text not like 'create%' and sql_text not like 'declare%' and sql_text not like '%OPT_DYN_SAMP%' and sql_text not like 'LOCK TABLE "%' order by sql_text;
drop table t88q purge;
exit

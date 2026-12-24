set feedback off linesize 200 tab off pagesize 100
col sql_text format a120
create table t88m (n number, s varchar2(10));
variable x varchar2(10)
variable y number
exec :x := 'a'; :y := 1;
declare
  v varchar2(10) := 'a'; w number := 1; c number;
begin
  select count(*) into c from t88m where s = :x and n = w;
  select count(*) into c from t88m where n = w and s = :x and 1 = 1;
  select count(*) into c from t88m where s = :x and n = :y and s = v;
  select count(*) into c from t88m where s = :x and n = 2 and s = :x;
  select count(*) into c from t88m where n=:y+1;
  select count(*) into c from t88m where n = :Y + 3;
end;
/
select distinct sql_id, sql_text from v$sql where upper(sql_text) like '%T88M%' and sql_text not like '%v$sql%' and sql_text not like 'create%' and sql_text not like 'declare%' and sql_text not like '%OPT_DYN_SAMP%' and sql_text not like 'LOCK TABLE "%' order by sql_text;
drop table t88m purge;
exit

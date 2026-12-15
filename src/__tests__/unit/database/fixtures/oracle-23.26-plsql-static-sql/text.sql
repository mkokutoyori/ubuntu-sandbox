set feedback off linesize 200 tab off pagesize 100
col sql_text format a120
create table t88t (n number, s varchar2(10));
insert into t88t values (1, 'a');
create procedure p88t(v varchar2) as begin update t88t set n = n + 1 where s = v; end;
/
declare
  n number; v varchar2(10) := 'a'; w number := 5; c number;
  cursor k(p varchar2) is select n from t88t where s = p and n >= 0;
begin
  select count(*) into n from t88t where s = v /* comment */;
  select   count(*)
    into n
    from t88t  -- line comment
   where n > w and s = v and s <> 'Lit';
  update t88t set n = n + w where s = v and n < 100;
  insert into t88t (n, s) values (w, 'ins');
  delete from t88t where s = 'ins' and n = w;
  for r in (select n from t88t where s = v and n > 0 /* loop */) loop null; end loop;
  select Count(*) into n from T88t where S = 'MixedCase' and "N" = 1;
  select /*+ FULL(t88t) */ count(*) into c from t88t where s = v;
  select count(*) into c from t88t where s = v and n < w and s = v;
  open k(v); fetch k into c; close k;
  select count(*) into c from t88t where s = 'it''s' and n = w;
  select count(*)
    into c from t88t where n=w+1 -- trailing
  ;
  select count(*) into c from t88t where s = upper(v) and n <> w;
  for r in (select n, s from t88t where s = 'a') loop
    update t88t set n = r.n where s = r.s;
  end loop;
end;
/
exec p88t('a')
select distinct sql_id, sql_text from v$sql where upper(sql_text) like '%T88T%' and sql_text not like '%v$sql%' and sql_text not like 'create%' and sql_text not like 'insert into t88t values%' and sql_text not like 'declare%' and sql_text not like '%OPT_DYN_SAMP%' and sql_text not like 'LOCK TABLE "%' order by sql_text;
drop procedure p88t;
drop table t88t purge;
exit

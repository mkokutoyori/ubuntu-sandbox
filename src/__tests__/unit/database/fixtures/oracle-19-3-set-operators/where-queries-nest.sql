set define off tab off lines 200 pages 100 feedback on serveroutput on
create table zz1 as (select 1 a, 1 b from dual union select 2, 2 from dual) minus select 1, 1 from dual;
select * from zz1;
insert into zz1 (select 3, 3 from dual) union all (select 4, 4 from dual minus (select 4, 4 from dual minus select 4, 4 from dual));
select * from zz1 order by a;
create view zv1 as select a from zz1 minus select 2 from dual minus select 4 from dual;
select * from zv1;
select a from zz1 where a in ((select 2 from dual union select 3 from dual) minus select 3 from dual);
select a from zz1 where exists ((select 1 from dual minus select 1 from dual) union all select 1 from dual where a = 3);
select (select 1 from dual minus select 2 from dual minus select 3 from dual) x from dual;
select * from ((select 1 n from dual) union all (select 2 from dual)) order by n desc;
select * from ((select 1 n from dual union select 2 from dual) minus select 1 from dual) t where t.n > 0;
select 1, 1 from dual minus (select 1, 2 from dual union select 3, 4 from dual);
select null n from dual union all select null from dual union all select 'abc' from dual;
select 1 n from dual union all select null from dual union all select 'abc' from dual;
select 1 n from dual union all select 2.55 from dual union all select null from dual;
select 'a' c from dual union all select 'abcdef' from dual union all select 'abc' from dual;
select 1 a from dual union select 2 from dual order by b;
select 1 a from dual union (select 2 b from dual) order by b;
select 1 a from dual union (select 2 b from dual) order by 2;
select 1 a from dual union (select 2 b from dual order by 1) order by 1;
(select 1 a from dual union select 2 from dual order by 1) minus select 1 from dual;
(select 1 a from dual order by 1) order by 1;
select 1 a from dual order by 1 union select 2 from dual;
select 1 a from dual union select 2 from dual) order by 1;
with t as (select 1 a from dual) (select a from t union all select a from t) minus select 2 from dual;
with t as (select 1 a from dual) select a from t union all (select a+1 from t) order by 1 desc;
declare
  cursor c is (select 1 n from dual union all select 2 from dual) minus select 1 from dual;
  k number;
begin
  for r in c loop dbms_output.put_line('c '||r.n); end loop;
  for r in ((select 5 n from dual) union all (select 6 from dual) order by 1 desc) loop dbms_output.put_line('f '||r.n); end loop;
  select count(*) into k from (select 1 from dual minus select 2 from dual minus select 1 from dual);
  dbms_output.put_line(k);
end;
/
select 1/a from zz1 union all select 1/0 from dual union all select 5 from dual;
select 1 from dual union all select 2 from dual union all select 1/0 from dual;
select 1 from dual union select 2 from dual union all select 1/0 from dual;
select 1 a, 2 b from dual minus select 1 from dual minus select 1, 2 from dual;
select 1 from dual except select 2 from dual;
drop view zv1;
drop table zz1 purge;

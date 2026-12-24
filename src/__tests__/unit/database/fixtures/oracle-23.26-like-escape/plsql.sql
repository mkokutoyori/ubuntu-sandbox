set feedback off tab off serveroutput on
create table t84 (s varchar2(10));
insert into t84 values ('a_b');
insert into t84 values ('axb');
create or replace function f84(v varchar2, p varchar2, e varchar2) return number is
begin
  if v like p escape e then return 1; elsif not (v like p escape e) then return 0; end if;
  return -1;
end;
/
select f84('ab', 'a\b', '\') r1, f84('a\b', 'a\b', '\') r2, f84('ab', 'a\', '\') r3, f84('a\', 'a\', '\') r4, f84('a', 'a', '') r5 from dual;
select f84('a\b', 'a\\b', '\') r6, f84('a_b', 'a\_b', '\') r7, f84('axb', 'a\_b', '\') r8, f84('ab', 'a\%', '\') r9 from dual;
select f84(null, 'a\', '\') r12, f84('ab', null, '\') r13 from dual;
declare
  b boolean;
  e varchar2(2);
begin
  b := 'ab' not like 'a\b' escape '\';
  dbms_output.put_line(case when b then 'n1 1' when not b then 'n1 0' else 'n1 null' end);
  b := 'a%' like 'a%%' escape '%';
  dbms_output.put_line(case when b then 'n3 1' when not b then 'n3 0' else 'n3 null' end);
  b := null like 'a' escape '\\';
  dbms_output.put_line(case when b then 'n4 1' when not b then 'n4 0' else 'n4 null' end);
  b := 'ab' like 'a%' escape e;
  dbms_output.put_line(case when b then 'n5 1' when not b then 'n5 0' else 'n5 null' end);
end;
/
declare
  b boolean;
begin
  b := 'ab' like 'a%' escape '\\';
  dbms_output.put_line(case when b then 'n6 1' when not b then 'n6 0' else 'n6 null' end);
exception when others then dbms_output.put_line(sqlerrm);
end;
/
begin
  for r in (select s from t84 where s like 'a\_b' escape '\') loop
    dbms_output.put_line('loop ' || r.s);
  end loop;
end;
/
drop function f84;
drop table t84 purge;
exit

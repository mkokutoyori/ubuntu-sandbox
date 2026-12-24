set feedback off tab off serveroutput on
select case when 'abc' like 'a%c' then 1 else 0 end pct, case when 'abc' like 'a_c' then 1 else 0 end one, case when 'ABC' like 'a%' then 1 else 0 end cased from dual;
select case when 'a%' like 'a\%' escape '\' then 1 else 0 end x, case when 'ab' like 'a\%' escape '\' then 1 else 0 end y, case when 'a\b' like 'a\\b' escape '\' then 1 else 0 end z from dual;
select case when 'ab' like 'a%%' escape '%' then 1 else 0 end x, case when 'a%' like 'a%%' escape '%' then 1 else 0 end y from dual;
select case when null like 'a\b' escape '\' then 1 else 0 end x, case when 'ab' not like 'a_' then 1 else 0 end y from dual;
declare
  b boolean;
begin
  b := 'abc' like 'a_c';
  dbms_output.put_line(case when b then 'w1 1' when not b then 'w1 0' else 'w1 null' end);
  b := 'abc' not like 'b%';
  dbms_output.put_line(case when b then 'w2 1' when not b then 'w2 0' else 'w2 null' end);
end;
/
exit

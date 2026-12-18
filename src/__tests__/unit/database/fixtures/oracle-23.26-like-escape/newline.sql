set feedback off tab off serveroutput on
select case when 'a'||chr(10)||'b' like 'a%b' then 1 else 0 end pct, case when 'a'||chr(10)||'b' like 'a_b' then 1 else 0 end one, case when 'a'||chr(13)||chr(10)||'b' like 'a__b' then 1 else 0 end two from dual;
select case when 'a'||chr(10)||'b' like 'a\_b' escape '\' then 1 else 0 end esc, case when 'a_b' like 'a\_b' escape '\' then 1 else 0 end lit, case when chr(10) like '%' then 1 else 0 end nl from dual;
select count(*) c from (select 'one'||chr(10)||'two' t from dual) where t like 'one%';
select case when 'a'||chr(10)||'b' not like 'a%b' then 1 else 0 end nlk from dual;
select count(*) c from dual where 'a'||chr(10)||'b' like 'a%' escape '\';
declare
  b boolean;
begin
  b := 'a'||chr(10)||'b' like 'a%b';
  dbms_output.put_line(case when b then 'p1 1' when not b then 'p1 0' else 'p1 null' end);
  b := 'a'||chr(10)||'b' like 'a_b';
  dbms_output.put_line(case when b then 'p2 1' when not b then 'p2 0' else 'p2 null' end);
end;
/
exit

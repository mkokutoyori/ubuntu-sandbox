set feedback off tab off
create or replace function h89(n number) return number is
begin
  return 1/n;
end;
/
create or replace function o89(n number) return number is
  x number;
begin
  select 2 * h89(n) into x from dual;
  return x;
end;
/
select 1 + o89(0) r from dual;
select h89(1) + h89(0) r from dual;
select h89(1) + o89(1) + o89(0) r from dual;
select 1 + o89(1) r from dual;
drop function o89;
drop function h89;
exit

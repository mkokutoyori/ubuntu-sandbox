set feedback off tab off
create or replace function i89(n number) return number is
begin
  return nosuch_v;
end;
/
select 1 + i89(0) r from dual;
create or replace function k89(n number) return number is
begin
  return n;
end;
/
select 1 + k89(1, 2) r from dual;
select 1 + k89('x') r from dual;
select 1 + k89(2) r from dual;
drop function i89;
drop function k89;
exit

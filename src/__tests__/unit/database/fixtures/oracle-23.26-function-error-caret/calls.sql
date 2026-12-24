set feedback off tab off
create table t89 (n number);
insert into t89 values (0);
create or replace function h89(n number) return number is
begin
  return 1/n;
end;
/
create or replace function r89(n number) return number is
begin
  raise_application_error(-20001, 'boom ' || n);
end;
/
create or replace function v89(n varchar2) return number is
  x varchar2(1);
begin
  x := n;
  return 1;
end;
/
create or replace package p89 as
  function f(n number) return number;
end;
/
create or replace package body p89 as
  function f(n number) return number is
  begin
    return 1/n;
  end;
end;
/
select h89(0) r from dual;
select 1 + h89(0) r from dual;
select nvl(h89(0), 1) r from dual;
select 1 r from dual where h89(0) = 1;
select sys.h89(0) r from dual;
select p89.f(0) r from dual;
select sys.p89.f(0) r from dual;
select r89(3) r from dual;
select h89(n) r from t89;
select 1 r
  from dual
 where 1 = h89(0);
insert into t89 values (h89(0));
update t89 set n = h89(0);
select h89 (0) r from dual;
select "H89"(0) r from dual;
select 1 + v89('abc') r from dual;
drop package p89;
drop function h89;
drop function r89;
drop function v89;
drop table t89 purge;
exit

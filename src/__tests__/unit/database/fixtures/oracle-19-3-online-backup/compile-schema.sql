set lines 80
create user zown identified by "Refuge-2450-Alpes" quota 5m on users;
grant create session to zown;
create table zown.t1 (a number);
create view zown.v1 as select a from zown.t1;
create procedure zown.p1 as n number; begin select a into n from t1; end;
/
create function zown.f1 return number as begin return zz; end;
/
create view system.vz as select 1 a from dual;
drop table zown.t1 purge;
create table zown.t1 (a number);
select substr(object_name,1,8) n, object_type, status from dba_objects where owner='ZOWN' order by 1;
exec dbms_utility.compile_schema('ZOWN')
select substr(object_name,1,8) n, object_type, status from dba_objects where owner='ZOWN' order by 1;
drop table zown.t1 purge;
exec dbms_utility.compile_schema('ZOWN', false)
select substr(object_name,1,8) n, object_type, status from dba_objects where owner='ZOWN' order by 1;
create table zown.t1 (a number);
exec dbms_utility.compile_schema(schema=>'ZOWN', compile_all=>false)
select substr(object_name,1,8) n, object_type, status from dba_objects where owner='ZOWN' order by 1;
connect zown/"Refuge-2450-Alpes"
exec dbms_utility.compile_schema('SYSTEM')
exec dbms_utility.compile_schema('ZOWN')
exec dbms_utility.compile_schema(user)
connect / as sysdba
drop view system.vz;
drop user zown cascade;

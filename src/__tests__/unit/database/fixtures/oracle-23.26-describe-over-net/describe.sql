set feedback on
connect system/oracle@localhost:1521/FREEPDB1
create table t82 (n number(5), s varchar2(10) not null, d date);
create view v82 as select n, s from t82;
create synonym y82 for t82;
create synonym c82a for c82b;
create synonym c82b for c82a;
create or replace type o82 as object (a number(4), b varchar2(6));
/
create or replace procedure p82 (a in number, b out varchar2) as begin b := 'x'; end;
/
create or replace function f82 (a number default 1) return number as begin return a; end;
/
create or replace package k82 as procedure pp (x in number); function ff return date; end;
/
desc t82
desc v82
desc y82
desc c82a
desc o82
desc p82
desc f82
desc k82
desc system.t82
desc nosuch_t82
desc global_name
drop package k82;
drop function f82;
drop procedure p82;
drop type o82;
drop synonym c82a;
drop synonym c82b;
drop synonym y82;
drop view v82;
drop table t82 purge;
exit

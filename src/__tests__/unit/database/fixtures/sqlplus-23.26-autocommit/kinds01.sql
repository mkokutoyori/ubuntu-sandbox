set tab off
create table ac67c (a number);
set autocommit on
prompt ## block
begin insert into ac67c values (1); end;
/
prompt ## exec
exec insert into ac67c values (2)
prompt ## call
create or replace procedure pc67 as begin null; end;
/
call pc67();
prompt ## feedback 6
set feedback 6
insert into ac67c values (3);
prompt ## feedback 1
set feedback 1
insert into ac67c values (4);
set feedback on
prompt ## failed block
begin insert into ac67c values ('x'); end;
/
prompt ## pending then set autocommit on
set autocommit off
insert into ac67c values (5);
set autocommit on
rollback;
select count(*) from ac67c;
prompt ## savepoint
set autocommit 3
insert into ac67c values (6);
savepoint s1;
insert into ac67c values (7);
rollback to savepoint s1;
insert into ac67c values (8);
insert into ac67c values (9);
rollback;
select count(*) from ac67c;
prompt ## call counts?
set autocommit 2
insert into ac67c values (10);
call pc67();
rollback;
select count(*) from ac67c;
prompt ## select for update counts?
insert into ac67c values (11);
select a from ac67c where a = 1 for update;
rollback;
select count(*) from ac67c;
prompt ## lock table counts?
insert into ac67c values (12);
lock table ac67c in exclusive mode;
rollback;
select count(*) from ac67c;
prompt ## connect resets?
insert into ac67c values (13);
connect / as sysdba
show autocommit
insert into ac67c values (14);
rollback;
select count(*) from ac67c;
drop table ac67c purge;
drop procedure pc67;
exit

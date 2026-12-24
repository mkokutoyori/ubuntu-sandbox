set tab off
set feedback off
create table ac67 (a number);
set autocommit 2
prompt ## feedback off: commit message?
insert into ac67 values (1);
insert into ac67 values (2);
prompt ## exec counts?
insert into ac67 values (3);
exec null
rollback;
select count(*) from ac67;
prompt ## merge counts?
insert into ac67 values (4);
merge into ac67 t using (select 99 a from dual) s on (t.a = s.a) when not matched then insert values (s.a);
rollback;
select count(*) from ac67;
prompt ## ddl resets?
insert into ac67 values (5);
create table ac67b (a number);
insert into ac67 values (6);
rollback;
select count(*) from ac67;
prompt ## select for update counts?
insert into ac67 values (7);
select count(*) from ac67 for update;
rollback;
select count(*) from ac67;
prompt ## set autocommit again resets?
insert into ac67 values (8);
set autocommit 2
insert into ac67 values (9);
rollback;
select count(*) from ac67;
prompt ## immediate
set autocommit on
set feedback on
insert into ac67 values (10);
delete from ac67 where a = 10;
drop table ac67 purge;
drop table ac67b purge;
exit

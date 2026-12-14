set tab off
create table ac67w (a number);
show autocommit
insert into ac67w values (1);
rollback;
select count(*) from ac67w;
set autocommit on
show autocommit
set feedback off
insert into ac67w values (2);
rollback;
select count(*) from ac67w;
set feedback on
drop table ac67w purge;
exit

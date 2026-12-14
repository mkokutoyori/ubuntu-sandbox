set tab off
create table ac67d (a number constraint ac67d_c check (a > 0) deferrable initially deferred);
set autocommit on
prompt ## deferred violation at autocommit
insert into ac67d values (-1);
select count(*) from ac67d;
prompt ## timing
set timing on
insert into ac67d values (1);
set timing off
prompt ## autocommit 2 with deferred violation
set autocommit 2
insert into ac67d values (-2);
insert into ac67d values (2);
select count(*) from ac67d;
prompt ## rollback to unknown savepoint resets?
insert into ac67d values (3);
rollback to savepoint nope;
insert into ac67d values (4);
rollback;
select count(*) from ac67d;
prompt ## out of range keeps counter?
insert into ac67d values (5);
set autocommit -1
insert into ac67d values (6);
rollback;
select count(*) from ac67d;
prompt ## commit inside a block resets?
insert into ac67d values (7);
begin commit; end;
/
insert into ac67d values (8);
rollback;
select count(*) from ac67d;
drop table ac67d purge;
exit

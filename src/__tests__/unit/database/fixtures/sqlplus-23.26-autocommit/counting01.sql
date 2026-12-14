set tab off
create table ac67 (a number);
set autocommit 3
show autocommit
prompt ## two inserts then rollback
insert into ac67 values (1);
insert into ac67 values (2);
rollback;
select count(*) from ac67;
prompt ## three inserts then rollback
insert into ac67 values (1);
insert into ac67 values (2);
insert into ac67 values (3);
rollback;
select count(*) from ac67;
prompt ## a failed insert between two
insert into ac67 values (4);
insert into ac67 values ('x');
insert into ac67 values (5);
rollback;
select count(*) from ac67;
prompt ## a query and a block
insert into ac67 values (6);
select count(*) from ac67;
begin insert into ac67 values (7); end;
/
rollback;
select count(*) from ac67;
prompt ## explicit commit resets?
insert into ac67 values (8);
insert into ac67 values (9);
commit;
insert into ac67 values (10);
rollback;
select count(*) from ac67;
prompt ## update deleting zero rows
update ac67 set a = a where 1 = 0;
update ac67 set a = a where 1 = 0;
insert into ac67 values (11);
rollback;
select count(*) from ac67;
drop table ac67 purge;
exit

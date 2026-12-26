create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, create any directory to zcu;
connect zcu/Zcu_12345
create global temporary table g (id number, n number) on commit preserve rows;
create index gi on g (id);
insert into g values (1, 1);
commit;
drop index gi;
alter index gi rebuild;
alter index gi rename to gj;
alter index gj unusable;
alter index gj invisible;
create index gk on g (n);
truncate table g;
alter index gj rebuild;
alter index gj unusable;
select index_name, status, visibility, temporary, duration from user_indexes;
drop index gj;
connect / as sysdba
drop user zcu cascade;

set lines 170 pages 100 tab off
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table, create type to zcu;
connect zcu/Zcu_12345
create type nt as table of number(3);
/
create type vt as varray(3) of number(3);
/
create type ob as object (k number(3), v varchar2(3), w vt);
/
create table c (id number, n nt, o ob, v vt) nested table n store as c_n;
insert into c (id, n) values (1, nt(1000));
insert into c (id, v) values (1, vt(1000));
insert into c (id, o) values (1, ob(1000, 'a', null));
insert into c (id, o) values (1, ob(10, 'abcd', null));
insert into c (id, o) values (1, ob(10, 'abc', vt(1000)));
insert into c (id, n) select 1, nt(1000) from dual;
insert into c (id, n) values (1, nt(1));
update c set n = nt(1000);
update c set o = ob(1000, 'a', null);
update c set v = vt(1000);
select ob(1000, 'a', null) from dual;
select ob(10, 'a', vt(1000)) from dual;
select vt(1000) from dual;
insert into c (id, n) values (1, nt('x'));
insert into c (id, v) values (1, vt('x'));
select nt('x') from dual;
update c set n = nt('x');
connect / as sysdba
drop user zcu cascade;

set lines 170 pages 100
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
create user zcv identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create any table to zcu;
create cluster zcv.zcl (d number(4)) hashkeys 5 size 200 tablespace system;
create cluster system.zcl (d number(4)) hashkeys 5 size 200 tablespace users;
create cluster system.zcm (d number(4)) hashkeys 5 size 200;
create cluster system.zcn (d number(4)) hashkeys 5 size 200;
connect zcu/Zcu_12345
create table t1 (d number(4)) cluster zcv.zcl (d);
create table t2 (d number(4)) cluster system.zcl (d);
create table t3 (d number(4)) cluster system.zcm (d);
create table system.t4 (d number(4)) cluster system.zcm (d);
create table zcv.t5 (d number(4)) cluster zcv.zcl (d);
connect / as sysdba
grant unlimited tablespace to zcu;
connect zcu/Zcu_12345
create table t3 (d number(4)) cluster system.zcm (d);
connect / as sysdba
drop cluster system.zcl including tables;
drop cluster system.zcm including tables;
drop cluster system.zcn including tables;
drop user zcu cascade;
drop user zcv cascade;

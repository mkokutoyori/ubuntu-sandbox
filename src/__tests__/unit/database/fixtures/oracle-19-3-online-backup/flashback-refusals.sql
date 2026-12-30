create user zflash identified by "Refuge-2450-Alpes" quota 5m on users;
grant create session,create table,create materialized view to zflash;
create table zflash.t (a number);
create table zt (a number);
flashback table zt to scn 1000;
flashback table zflash.t to scn 1000;
alter table zflash.t enable row movement;
flashback table zflash.t to scn 1000;
alter table zt enable row movement;
flashback table zt to scn 1000;
drop table zt purge;
connect zflash/"Refuge-2450-Alpes"
create materialized view mv as select * from t;
flashback table mv to scn 1000;
create view v as select * from t;
flashback table v to scn 1000;
connect / as sysdba
flashback table zflash.mv to scn 1000;
drop user zflash cascade;

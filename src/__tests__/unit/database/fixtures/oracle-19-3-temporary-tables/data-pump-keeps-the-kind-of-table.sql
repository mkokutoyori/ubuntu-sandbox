set define off
create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table to zcu;
connect zcu/Zcu_12345
create global temporary table g (id number) on commit preserve rows;
insert into g values (1);
create table i (id number primary key, n number) organization index;
insert into i values (1, 1);
create table c (id number) compress pctfree 5 enable row movement;
insert into c values (1);
create table r (id number);
insert into r values (1);
commit;
alter table r read only;
connect / as sysdba
host expdp \"/ as sysdba\" schemas=ZCU dumpfile=zcu_gt.dmp reuse_dumpfiles=y directory=DATA_PUMP_DIR logtime=none 2>&1 | grep "Processing\|imported" | cut -c 1-60
drop user zcu cascade;
host impdp \"/ as sysdba\" schemas=ZCU dumpfile=zcu_gt.dmp directory=DATA_PUMP_DIR logtime=none 2>&1 | grep "Processing\|imported" | cut -c 1-60
set lines 150 pages 100 tab off
column table_name format a10
select table_name, temporary, duration, iot_type, compression, pct_free, row_movement, read_only, logging from dba_tables where owner = 'ZCU' order by 1;
select count(*) from zcu.g;
select count(*) from zcu.r;
drop user zcu cascade;

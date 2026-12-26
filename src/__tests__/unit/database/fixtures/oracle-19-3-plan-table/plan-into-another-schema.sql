create user zcu identified by "Zcu_12345" quota unlimited on users;
grant create session, create table to zcu;
connect zcu/Zcu_12345
set lines 160 pages 100 tab off
create table t (id number);
@?/rdbms/admin/utlxplan
rename plan_table to mine;
explain plan into zorg.mine for select * from t;
explain plan into zcu.mine for select * from t;
explain plan into sys.plan_table$ for select * from t;
explain plan into sys.zorg for select * from t;
select count(*) from mine;
rollback;
select count(*) from mine;
connect / as sysdba
drop user zcu cascade;

set define off tab off long 1000000 longchunksize 32767 lines 200 pages 0 trimspool on feedback off
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table, create procedure, advisor to zru;
connect zru/Zru_pass1
create table zt (id number, grp number, txt varchar2(40), code varchar2(10), d date);
insert into zt select level, mod(level,100), rpad('x',40,'x'), to_char(mod(level,18000)), date '2020-01-01'+mod(level,1000) from dual connect by level<=20000;
create table zd (gid number constraint zd_pk primary key, name varchar2(20));
insert into zd select level-1, 'g'||level from dual connect by level<=100;
commit;
exec dbms_stats.gather_table_stats(user,'ZT')
create index zi1 on zt(id);
create index zi2 on zt(id,grp);
create index zi3 on zt(grp);
create index zi4 on zt(code,d);
explain plan for select id, grp from zt where id > 100;
prompt ## select id, grp from zt where id > 100
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id, grp from zt where id > 10000;
prompt ## select id, grp from zt where id > 10000
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id, grp from zt where id > 15000;
prompt ## select id, grp from zt where id > 15000
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id, grp from zt where id > 14000;
prompt ## select id, grp from zt where id > 14000
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt where id > 14000;
prompt ## select id from zt where id > 14000
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt where id > 14500;
prompt ## select id from zt where id > 14500
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt where id > 15000;
prompt ## select id from zt where id > 15000
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt where id > 15100;
prompt ## select id from zt where id > 15100
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt;
prompt ## select id from zt
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id, grp from zt where grp > 5;
prompt ## select id, grp from zt where grp > 5
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id, grp from zt where grp = 5;
prompt ## select id, grp from zt where grp = 5
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select grp from zt where grp > 5;
prompt ## select grp from zt where grp > 5
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select grp from zt where grp between 5 and 20;
prompt ## select grp from zt where grp between 5 and 20
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select count(*) from zt where id > 5;
prompt ## select count(*) from zt where id > 5
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select count(*) from zt;
prompt ## select count(*) from zt
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select code, d from zt where d > sysdate;
prompt ## select code, d from zt where d > sysdate
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select code from zt where code like '1%';
prompt ## select code from zt where code like '1%'
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select code from zt where upper(code) = '5';
prompt ## select code from zt where upper(code) = '5'
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt where id <> 5;
prompt ## select id from zt where id <> 5
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt where id is not null;
prompt ## select id from zt where id is not null
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
explain plan for select id from zt where grp = 5 and id > 5;
prompt ## select id from zt where grp = 5 and id > 5
select plan_table_output from table(dbms_xplan.display) where plan_table_output not like 'Plan hash%';
select id||':'||io_cost||'/'||cpu_cost from plan_table where id=1;
delete plan_table;
connect / as sysdba
drop user zru cascade;

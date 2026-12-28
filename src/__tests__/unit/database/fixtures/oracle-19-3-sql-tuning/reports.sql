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
create or replace function zrep(p varchar2) return clob is pragma autonomous_transaction; n varchar2(100); r clob; begin
 n := dbms_sqltune.create_tuning_task(sql_text=>p, task_name=>'ZQ'); dbms_sqltune.execute_tuning_task('ZQ');
 r := dbms_sqltune.report_tuning_task('ZQ'); dbms_sqltune.drop_tuning_task('ZQ'); commit;
 r := regexp_replace(r, 'IDX\$\$_[0-9A-F]{4}', 'IDX$$_TASK'); r := regexp_replace(r, 'Plan hash value: [0-9]+', 'Plan hash value: n');
 return substr(r, instr(r,'Schema Name')); end;
/
column r format a130
select zrep('select t.id, d.name from zt t, zd d where t.grp = d.gid and d.name = ''g7''') r from dual;
exec dbms_stats.gather_table_stats(user,'ZD')
select zrep('select * from zt where id = 42') r from dual;
select zrep('select * from zt where id = 42 and grp = 42') r from dual;
select zrep('select id'||chr(10)||'  from zt'||chr(10)||' where grp = 1') r from dual;
select zrep('select id from zt where grp = 1 union select id from zt where grp = 2') r from dual;
select zrep('select * from nope') r from dual;
select zrep('select nope from zt') r from dual;
select zrep('selec 1') r from dual;
select zrep('insert into zt (id) values (1)') r from dual;
select zrep('create table a (b number)') r from dual;
select zrep('select * from zt where id = :b') r from dual;
select zrep('select a.id, b.id from zt a, zt b where a.id = b.id and a.grp = 3 and a.code = ''77''') r from dual;
select zrep('select max(id) from zt') r from dual;
select zrep('select a.name, b.name from zd a, zd b') r from dual;
select zrep('delete from zt where id = 7') r from dual;
select zrep('select username from all_users where username = ''SYS''') r from dual;
connect / as sysdba
drop user zru cascade;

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
exec dbms_stats.gather_table_stats(user,'ZD')
create or replace procedure zb(p varchar2) is n varchar2(100); r clob; a varchar2(200); begin
 n := dbms_sqltune.create_tuning_task(sql_text=>p, task_name=>'ZQ'); dbms_sqltune.execute_tuning_task('ZQ');
 r := dbms_sqltune.report_tuning_task('ZQ'); dbms_sqltune.drop_tuning_task('ZQ');
 for i in 1..3 loop exit when regexp_substr(r,'create index [^;]*',1,i) is null; a := a||' '||regexp_substr(r,'on ZRU[^;]*\);',1,i); end loop;
 dbms_output.put_line(p||' =>'||a); end;
/
set serveroutput on size unlimited
exec zb('select * from zd where name = ''g7''')
exec zb('select name from zd where name = ''g7''')
exec zb('select * from zt where id > 19000')
exec zb('select * from zt where id > 18000')
exec zb('select * from zt where id > 16000')
exec zb('select id from zt where id > 10000')
exec zb('select id, grp from zt where id > 100')
exec zb('select grp from zt where grp > 90')
exec zb('select txt from zt where grp = 5')
exec zb('select grp, d from zt where grp = 5')
exec zb('select grp, d, code from zt where grp = 5')
exec zb('select grp, d, code, id from zt where grp = 5')
exec zb('select * from zt where grp = 5 and d = date ''2020-01-06''')
exec zb('select * from zt where grp = 5 and id > 19000')
exec zb('select * from zt where grp = 5 and code > ''5''')
exec zb('select * from zt where id > 19000 and code > ''5''')
exec zb('select t.id, d.name from zt t join zd d on t.grp = d.gid where t.code = ''7''')
exec zb('select t.id, d.name from zt t, zd d where t.grp = d.gid and d.name = ''g7''')
exec zb('select count(*) from zt where grp = 5')
exec zb('select max(id) from zt where grp = 5')
exec zb('select max(id) from zt where code = ''7''')
exec zb('select sum(id) from zt where grp = 5')
exec zb('select id from zt order by id')
exec zb('select id from zt where grp = 1 order by d')
exec zb('select grp, count(*) from zt group by grp')
exec zb('select grp, count(*) from zt where d = date ''2020-01-05'' group by grp')
exec zb('select distinct grp from zt')
exec zb('select * from zt where id is null')
exec zb('select * from zt where id <> 5')
exec zb('select * from zt where upper(code) = ''X''')
exec zb('select * from zt where id + 1 = 5')
exec zb('select * from zt where trunc(d) = date ''2020-01-06''')
exec zb('select id from zt where code = ''77'' and grp = 3')
exec zb('select id from zt where grp = 5 and d > date ''2022-09-01''')
exec zb('select z.id, z.grp from zt z where z.d = date ''2020-01-04''')
exec zb('select * from zt where id >= 5 and id < 9')
exec zb('select * from zt where id = 4 union all select * from zt where id = 5')
exec zb('update zt set grp = 1 where code = ''5'' and d = sysdate')
exec zb('delete from zt where grp = 5')
exec zb('select * from (select * from zt where id = 4)')
exec zb('select * from zt where id = ''4''')
connect / as sysdba
drop user zru cascade;

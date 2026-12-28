set define off tab off lines 160 pages 0 feedback off trimspool on
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table, create procedure to zru;
connect zru/Zru_pass1
set feedback off pages 0 lines 160
create table zt (id number, grp number, txt varchar2(40), code varchar2(10), d date);
insert into zt select level, mod(level,100), rpad('x',40,'x'), to_char(mod(level,18000)), date '2020-01-01'+mod(level,1000) from dual connect by level<=20000;
create table zd (gid number constraint zd_pk primary key, name varchar2(20));
insert into zd select level-1, 'g'||level from dual connect by level<=100;
create table ze (a number, b number);
insert into ze select level, mod(level,7) from dual connect by level<=3000;
create table z1 (a number);
insert into z1 values (1);
commit;
exec dbms_stats.gather_schema_stats(user)
create or replace procedure p(q varchar2) is c sys_refcursor; l varchar2(300); begin
 delete from plan_table; execute immediate 'explain plan for '||q; dbms_output.put_line('## '||q);
 for r in (select * from table(dbms_xplan.display(null,null,'TYPICAL -NOTE'))) loop if r.plan_table_output not like 'Plan hash%' then dbms_output.put_line(r.plan_table_output); end if; end loop;
 for r in (select id, cpu_cost, io_cost, cost from plan_table order by id) loop l := l||r.id||':'||r.cost||'/'||r.io_cost||'/'||r.cpu_cost||' '; end loop; dbms_output.put_line(l); end;
/
set serveroutput on size unlimited feedback off
begin
p('select z1.a from z1, zt');
p('select ze.a from ze, zd');
p('select t.id from zt t, zd d where t.grp = d.gid and d.name = ''g5''');
p('select t.id from zt t, z1 d where t.id = d.a');
p('select t.id from zt t, z1 d where t.grp = d.a');
p('select t.id from zt t, zd d where t.id = d.gid');
p('select t.id from zt t, ze d where t.id = d.a and d.a = 7');
p('select t.id, d.b from zt t, ze d where t.id = d.a and d.b = 3 and t.code = ''9''');
p('delete from zt where id = 5');
p('update zt set grp = 1 where id = 5');
end;
/
create table zb (a number, b number, c varchar2(20));
insert into zb select level, mod(level,50), 'c'||mod(level,3000) from dual connect by level<=9000;
create table zg (b number, n varchar2(10));
insert into zg select level, 'n'||level from dual connect by level<=50;
commit;
exec dbms_stats.gather_table_stats(user,'ZB')
exec dbms_stats.gather_table_stats(user,'ZG')
set serveroutput on size unlimited
begin
p('select * from zb, zg where zb.b = zg.b');
p('select * from zb, zg where zb.b = zg.b and zg.n = ''n4''');
p('select * from zb, zg where zb.b = zg.b and zb.a = 4');
p('select * from zg, zd');
p('select * from zg, z1');
p('select * from z1, zg');
p('select * from z1 a, z1 b');
p('select * from zb, z1');
p('select * from zb, zg where zb.a = 4');
p('select zg.n from zb, zg');
end;
/
connect / as sysdba
drop user zru cascade;

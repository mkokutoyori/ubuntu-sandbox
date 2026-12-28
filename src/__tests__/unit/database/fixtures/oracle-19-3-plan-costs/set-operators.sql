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
end;
/
set serveroutput on size unlimited feedback off
begin
p('select id from zt where grp = 1 union select id from zt where id = 5');
p('select id from zt where grp = 1 union select gid from zd where gid = 5');
p('select a from ze union select gid from zd minus select a from z1');
p('select a from ze intersect select gid from zd');
p('select id from zt where grp = 1 union select id from zt where code = ''7''');
p('select id from zt where grp = 1 union select id from zt where grp = 2');
p('select a from z1 union select gid from zd');
p('select a from z1 union select gid from zd where gid = 3');
p('select a from ze minus select gid from zd');
p('select a from ze minus select a from z1 minus select gid from zd');
p('select a from ze intersect select gid from zd intersect select a from z1');
p('select gid from zd intersect select a from ze');
p('select a from ze minus select gid from zd union select a from z1');
p('select a from ze minus select gid from zd order by 1');
p('select a from ze minus select a from ze');
p('select a from ze minus (select gid from zd union select a from z1)');
end;
/
connect / as sysdba
drop user zru cascade;

set define off tab off serveroutput on lines 160 pages 100
create user zmv identified by "Zmv#2026x" quota unlimited on users;
grant create session, create table, advisor to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 160 pages 100
col task_name for a20
col description for a30
declare n varchar2(30) := 'NAMED'; d varchar2(60) := 'described by a variable'; begin
dbms_advisor.create_task('Segment Advisor', n, d); dbms_output.put_line(n||' / '||d); end;
/
declare i number; n varchar2(30); begin dbms_advisor.create_task('Segment Advisor', i, n);
dbms_output.put_line(case when n = 'TASK_'||i then 'a name made from the number' else n end); dbms_advisor.delete_task(n); end;
/
select task_name, description, status from user_advisor_tasks;
create table zp (a number, t varchar2(100)) partition by range (a) (partition p1 values less than (10), partition p2 values less than (20));
insert into zp select level, rpad('x',50,'x') from dual connect by level <= 9;
commit;
declare u number; ub number; f1 number; f1b number; f2 number; f2b number; f3 number; f3b number; f4 number; f4b number; fu number; fub number;
begin
dbms_space.space_usage(user,'ZP','TABLE PARTITION',u,ub,f1,f1b,f2,f2b,f3,f3b,f4,f4b,fu,fub,'P2');
dbms_output.put_line(u||' '||f1||' '||f2||' '||f3||' '||f4||' '||fu);
end;
/
connect / as sysdba
drop user zmv cascade;

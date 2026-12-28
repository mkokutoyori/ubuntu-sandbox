set define off tab off serveroutput on lines 200 pages 100
create user zmv identified by "Zmv#2026x" quota unlimited on users;
grant create session, create table, advisor to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 200 pages 100 long 20000
create table zempty (id number);
create table z001 as select level id from dual connect by level <= 1;
create table z010 as select level id from dual connect by level <= 10;
create table z100 as select level id from dual connect by level <= 100;
create table zwide as select rpad('x',1000,'x') t from dual connect by level <= 5;
create table zdel as select level id, rpad('x',500,'x') t from dual connect by level <= 20000;
delete from zdel;
create table zfull as select level id, rpad('x',500,'x') t from dual connect by level <= 20000;
create table zmove enable row movement as select level id, rpad('x',500,'x') t from dual connect by level <= 40000;
delete from zmove where id > 1000;
commit;
declare o number; n varchar2(30) := 'SEG'; begin
dbms_advisor.create_task('Segment Advisor', n, 'which tables to shrink');
for r in (select table_name s from user_tables order by 1) loop
dbms_advisor.create_object(n, 'TABLE', user, r.s, null, null, null, o);
dbms_output.put_line(o||' '||r.s);
end loop;
end;
/
col advisor_name for a20
col task_name for a20
col description for a30
col message for a120
col more_info for a90
col attr1 for a80
col attr2 for a80
col attr3 for a50
col type for a14
col command for a20
col benefit_type for a100
col parameter_name for a28
col parameter_value for a20
select task_name, advisor_name, status, description, how_created, source, read_only from user_advisor_tasks;
select parameter_name, parameter_value, parameter_type, is_default from user_advisor_parameters where task_name = 'SEG' order by 1;
exec dbms_advisor.execute_task('SEG')
select task_name, status, recommendation_count from user_advisor_tasks;
select object_id, type, attr1, attr2, attr3 from user_advisor_objects where task_name = 'SEG' order by 1;
select finding_id, type, object_id, message, more_info from user_advisor_findings where task_name = 'SEG' and object_id in (1,2,3,4,5,6) order by 1;
exec dbms_advisor.reset_task('SEG')
exec dbms_advisor.set_task_parameter('SEG','RECOMMEND_ALL','TRUE')
exec dbms_advisor.execute_task('SEG')
select parameter_value, is_default from user_advisor_parameters where task_name = 'SEG' and parameter_name = 'RECOMMEND_ALL';
select f.finding_id, f.type, o.attr2, f.message, f.more_info from user_advisor_findings f, user_advisor_objects o where f.task_name = 'SEG' and o.task_name = 'SEG' and o.object_id = f.object_id and o.attr2 <> 'ZMOVE' order by 1;
select f.type, regexp_replace(f.message,'\d+','n') message from user_advisor_findings f, user_advisor_objects o where f.task_name = 'SEG' and o.task_name = 'SEG' and o.object_id = f.object_id and o.attr2 = 'ZMOVE';
select rec_id, rank, type, benefit, regexp_replace(benefit_type,'\d+','n') benefit_type, finding_id, annotation_status from user_advisor_recommendations where task_name = 'SEG' order by 1;
select rec_id, action_id, command_id, command, object_id, attr1, attr2, attr3 from user_advisor_actions where task_name = 'SEG' order by 1,2;
exec dbms_advisor.mark_recommendation('SEG',1,'ACCEPT')
select rec_id, annotation_status from user_advisor_recommendations where task_name = 'SEG' order by 1;
alter table zdel enable row movement;
alter table zdel shrink space;
exec dbms_advisor.execute_task('SEG')
exec dbms_advisor.reset_task('SEG')
exec dbms_advisor.execute_task('SEG')
select f.type, o.attr2, f.message, f.more_info from user_advisor_findings f, user_advisor_objects o where f.task_name = 'SEG' and o.task_name = 'SEG' and o.object_id = f.object_id and o.attr2 = 'ZDEL';
exec dbms_advisor.delete_task('SEG')
select count(*) from user_advisor_tasks;
connect / as sysdba
drop user zmv cascade;

set lines 160 pages 60 tab off
col module format a34
col action format a10
col t format a40
create table vt(x number constraint vtpk primary key, y varchar2(20));
insert into vt select level, 'a' from dual connect by level<=100;
insert /* swz1v */ into vt values(1000,'b');
update /* swz1v */ vt set y='c' where x=1000;
delete /* swz1v */ from vt where x=1000;
insert /* swz1v */ into vt select 2000,'z' from dual;
commit;
select /* swz1v */ * from vt where x=5;
select /* swz1v */  * from vt where x=6;
select /* swz1v */ y from vt where x=6;
select /* swz1v */ x from vt where x=6;
select /* swz1v */ sysdate-sysdate from dual;
select /* swz1v */ dummy from dual;
begin /* swz1v */ null; end;
/
exec dbms_application_info.set_module('PAIE','CALCUL');
select /* swz1v */ count(*) from vt;
exec dbms_application_info.set_module(null,null);
select /* swz1v */ max(x) from vt;
select substr(sql_text,1,40) t, child_number c, case when plan_hash_value=0 then 'zero' else 'plan' end p, loaded_versions l, executions e, substr(module,1,7) module, action, users_opening uo, open_versions ov, kept_versions kv, object_status from v$sql where sql_text like '%/* swz1v */%' and sql_text not like '%v$sql%' order by 1;
select count(distinct plan_hash_value) n from v$sql where sql_text like 'select /* swz1v */ %* from vt%';
select count(*) n from v$sql s where sql_text like '%/* swz1v */%' and plan_hash_value<>0 and not exists (select 1 from v$sql_plan p where p.sql_id=s.sql_id and p.child_number=s.child_number and p.plan_hash_value=s.plan_hash_value);
select count(*) n from v$sqlarea a join v$sql s using(sql_id) where s.sql_text like '%/* swz1v */%' and a.plan_hash_value<>s.plan_hash_value;
select count(*) n from v$sqlstats a join v$sql s using(sql_id) where s.sql_text like '%/* swz1v */%' and a.plan_hash_value<>s.plan_hash_value;
select substr(module,1,7) module, action from v$session where sid=sys_context('userenv','sid');
create index vty on vt(y);
select substr(sql_text,1,40) t, child_number c, loaded_versions l, invalidations i, loads, case when plan_hash_value=0 then 'zero' else 'plan' end p, object_status from v$sql where sql_text like 'select /* swz1v */ % from vt%' order by 1;
select /* swz1v */ * from vt where x=5;
select substr(sql_text,1,40) t, child_number c, loaded_versions l, invalidations i, loads, executions e, object_status from v$sql where sql_text like 'select /* swz1v */ * from vt%' order by 1;
drop table vt;
select substr(sql_text,1,40) t, child_number c, loaded_versions l, invalidations i, loads, executions e, object_status from v$sql where sql_text like 'select /* swz1v */ % from vt%' order by 1;

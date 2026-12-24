set feedback off
set tab off
set linesize 120
set pagesize 100
alter system flush shared_pool;
create table q83v (n number);
commit /* q83-commit */;
insert /* q83-ins */ into q83v values (1);
savepoint q83s;
rollback /* q83-rb */ to savepoint q83s;
rollback /* q83-rb2 */;
alter session /* q83-as */ set nls_date_format = 'YYYY-MM-DD';
set transaction /* q83-st */ read only;
commit;
lock table q83v /* q83-lock */ in exclusive mode;
commit;
merge /* q83-merge */ into q83v t using dual on (1=0) when not matched then insert values (2);
update /* q83-upd */ q83v set n = 3;
delete /* q83-del */ q83v;
explain plan for select /* q83-xp */ * from q83v;
grant /* q83-grant */ select on q83v to system;
truncate /* q83-tr */ table q83v;
alter table /* q83-at */ q83v add (m number);
comment on table q83v is 'q83-comment';
select /* q83-sel */ count(*) from q83v;
column t format a60
select sql_id, command_type, '[' || sql_text || ']' t, executions from v$sql where sql_text like '%q83%' and sql_text not like '%v$sql%' order by command_type, sql_text;
drop table q83v purge;
exit

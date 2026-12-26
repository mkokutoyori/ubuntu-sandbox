set lines 160 serveroutput on long 2000 pages 100
create table zt (id number constraint ztpk primary key, v varchar2(3) not null, d number constraint ztck check (d > 0));
insert into zt values (1,'a',1); 
insert into zt values (2,'b',2);
exec dbms_errlog.create_error_log('ZT')
col ora_err_mesg$ for a60
col ora_err_tag$ for a5
col id for a5
col v for a5
col d for a5
col ora_err_rowid$ for a20
create unique index ztu on zt(v);
update zt set v = 'same' where id > 0 log errors reject limit unlimited;
update zt set v = 'sam' where id > 0 log errors reject limit unlimited;
update zt set id = 2 where id = 1 log errors reject limit unlimited;
insert into zt values (9, 'b', 1) log errors;
insert into zt values (9, 'b', 1) log errors reject limit 1;
delete from zt log errors reject limit -1;
update zt set d = 1 log errors reject limit;
update zt set d = 1 log errors reject 5;
delete from zt log;
delete from zt log errors into;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d, ora_err_mesg$ from err$_zt;
merge into zt using (select 1 id from dual) s on (zt.id = s.id) when matched then update set d = 0 delete where d = 0 log errors reject limit unlimited;
merge into zt using (select 1 id from dual) s on (zt.id = s.id) when matched then update set d = 0 log errors;
merge into zt using (select level id from dual connect by level < 5) s on (zt.id = s.id) when matched then update set d = 0 when not matched then insert values (s.id, null, 1) log errors reject limit 1;
merge into zt using (select 4 id from dual) s on (zt.id = s.id) when not matched then insert values (s.id, 'b', 1) log errors reject limit 1;
merge into zt using (select 1 id from dual) s on (zt.id = s.id) when matched then update set v = 'b' log errors reject limit 1;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d, ora_err_mesg$ from err$_zt;
var n number
update zt set d = 7 where id = 1 returning d into :n log errors reject limit unlimited;
print n
rollback;
drop table err$_zt purge;
drop table zt purge;

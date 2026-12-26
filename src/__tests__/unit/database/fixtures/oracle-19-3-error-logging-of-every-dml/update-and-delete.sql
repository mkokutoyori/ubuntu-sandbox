set lines 160 serveroutput on long 2000 pages 100
create table zt (id number constraint ztpk primary key, v varchar2(3) not null, d number constraint ztck check (d > 0));
insert into zt values (1,'a',1); 
insert into zt values (2,'b',2);
insert into zt values (3,'c',3);
exec dbms_errlog.create_error_log('ZT')
desc err$_zt
update zt set d = d - 2 log errors ('u1') reject limit unlimited;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt order by 1,4,5;
col ora_err_mesg$ for a80
select ora_err_mesg$, decode(ora_err_rowid$, rowidtochar((select rowid from zt where zt.id = err$_zt.id + 2)), 'same row', 'other') r from err$_zt;
select * from zt order by 1;
rollback;
delete from err$_zt;
update zt set v = v || 'xyz', id = 9 log errors into err$_zt ('u2') reject limit 1;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt order by 1,4,5;
select * from zt order by 1;
rollback;
truncate table err$_zt;
update zt set v = null log errors reject limit 5;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt order by 1,4,5;
update zt set v = null log errors;
update zt set id = 1 log errors reject limit unlimited;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt order by 1,4,5;
rollback;
create table zc (id number constraint zcfk references zt(id));
insert into zc values (2);
commit;
truncate table err$_zt;
delete from zt log errors ('del') reject limit unlimited;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt order by 1,4,5;
select * from zt order by 1;
rollback;
delete from zt where id = 2 log errors ('del');
drop table zc purge;
drop table err$_zt purge;
drop table zt purge;

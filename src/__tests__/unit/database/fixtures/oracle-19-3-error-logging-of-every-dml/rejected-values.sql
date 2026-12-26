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
update zt set d = 1/0 log errors reject limit unlimited;
update zt set d = 1/(id-1) log errors reject limit unlimited;
update zt set d = to_number(v) log errors reject limit unlimited;
insert into zt values (5, 'x', 'q') log errors reject limit unlimited;
insert into zt values (5, 'x', 1/0) log errors reject limit unlimited;
insert into zt select 5, 'x', 'w' from dual log errors reject limit unlimited;
insert into zt select 5, 'x', 1/0 from dual log errors reject limit unlimited;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d, ora_err_mesg$ from err$_zt;
select decode(ora_err_rowid$, null, 'none', 'rowid') r from err$_zt;
rollback;
drop table err$_zt purge;
drop table zt purge;

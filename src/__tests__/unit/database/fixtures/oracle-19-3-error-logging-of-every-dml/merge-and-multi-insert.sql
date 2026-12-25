set lines 160 serveroutput on long 2000 pages 100
create table zt (id number constraint ztpk primary key, v varchar2(3) not null, d number constraint ztck check (d > 0));
insert into zt values (1,'a',1); 
insert into zt values (2,'b',2);
insert into zt values (3,'c',3);
exec dbms_errlog.create_error_log('ZT')
merge into zt using (select 1 id, 'long' v, 5 d from dual union all select 7, 'n', -1 from dual union all select 8, 'ok', 8 from dual union all select 3, 'cc', 0 from dual) s on (zt.id = s.id)
 when matched then update set v = s.v, d = s.d when not matched then insert values (s.id, s.v, s.d) log errors ('mrg') reject limit unlimited;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt order by 1,4,5;
select * from zt order by 1;
rollback;
update zt set d = d log errors into err$_zork reject limit 1;
update zt set d = 'x' log errors reject limit unlimited;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt where ora_err_number$ = 1722;
update zt set d = d where id = 1/0 log errors reject limit unlimited;
truncate table err$_zt;
insert all into zt values (n, 'z', n) into zt values (n + 10, 'long', n) select level n from dual connect by level < 5 log errors ('all') reject limit unlimited;
insert all into zt values (n, 'z', n) log errors ('x1') reject limit unlimited into zt values (n + 10, 'long', n) log errors ('x2') reject limit unlimited select level n from dual connect by level < 5;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d from err$_zt order by 1,4,5;
select * from zt order by 1;
rollback;
begin update zt set d = 0 log errors reject limit 10; dbms_output.put_line(sql%rowcount); end;
/
drop table err$_zt purge;
drop table zt purge;

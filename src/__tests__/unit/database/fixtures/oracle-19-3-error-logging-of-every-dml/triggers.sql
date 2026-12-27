set lines 160 serveroutput on long 2000 pages 100
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number constraint ztpk primary key, v varchar2(3) not null, d number);
insert into zerr.zt values (1,'a',1);
insert into zerr.zt values (2,'b',2);
insert into zerr.zt values (3,'c',3);
exec dbms_errlog.create_error_log('ZERR.ZT')
create trigger zerr.ztt before insert or update or delete on zerr.zt for each row begin if nvl(:old.id, :new.id) in (2, 5) then raise_application_error(-20005, 'no '||nvl(:old.id, :new.id)); end if; :new.d := 77; end;
/
col ora_err_mesg$ for a60
col ora_err_tag$ for a5
col id for a5
col v for a5
col d for a5
update zerr.zt set v = 'q' log errors into zerr.err$_zt ('t') reject limit unlimited;
delete from zerr.zt log errors into zerr.err$_zt ('t') reject limit unlimited;
insert into zerr.zt values (5, 'i', 1) log errors into zerr.err$_zt ('t') reject limit unlimited;
merge into zerr.zt using (select level + 1 id from dual connect by level < 5) s on (zt.id = s.id) when matched then update set v = 'm' when not matched then insert values (s.id, 'm', 1) log errors into zerr.err$_zt ('m') reject limit unlimited;
select ora_err_number$, ora_err_optyp$, ora_err_tag$, id, v, d, ora_err_mesg$ from zerr.err$_zt;
update zerr.zt set v = 'q' log errors reject limit unlimited;
drop table zerr.err$_zt purge;
drop user zerr cascade;
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number primary key, v varchar2(3), w varchar2(20));
create trigger zerr.ztt before insert or update on zerr.zt for each row begin :new.w := nvl(to_char(:old.id), 'null') || ' ' || :new.v || case when :old.id is null then ' born' end; end;
/
insert into zerr.zt values (1, 'a', null);
select w from zerr.zt;
update zerr.zt set v = 'b';
select w from zerr.zt;
drop trigger zerr.ztt;
create trigger zerr.ztt before delete or update on zerr.zt for each row begin if :new.id is null and :old.id = 1 then :new.v := 'z'; end if; end;
/
update zerr.zt set v = 'c';
delete from zerr.zt;
drop trigger zerr.ztt;
exec sys.dbms_errlog.create_error_log('ZERR.ZT', 'ZLOG', 'SYS')
exec dbms_errlog.create_error_log('ZERR.ZT')
select owner || ' ' || table_name || ' ' || tablespace_name place from dba_tables where table_name in ('ERR$_ZT', 'ZLOG') order by 1;
drop table zlog purge;
drop user zerr cascade;

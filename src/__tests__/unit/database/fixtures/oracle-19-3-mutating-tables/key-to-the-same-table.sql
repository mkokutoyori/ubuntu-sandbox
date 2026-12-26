set serveroutput on lines 130
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.e (id number primary key, mgr number constraint efk references zerr.e (id) on delete cascade);
insert into zerr.e select level, level - 1 from dual where level > 1 connect by level < 6 union all select 1, null from dual;
commit;
delete from zerr.e where id = 3;
select * from zerr.e;
rollback;
delete from zerr.e where id > 1;
rollback;
create trigger zerr.ear before delete on zerr.e for each row begin dbms_output.put_line('row ' || :old.id); end;
/
create trigger zerr.eas after delete on zerr.e begin dbms_output.put_line('after statement'); end;
/
delete from zerr.e where id = 3;
delete from zerr.e where id = 1;
rollback;
alter table zerr.e drop constraint efk;
alter table zerr.e add constraint efk foreign key (mgr) references zerr.e (id) on delete set null;
delete from zerr.e where id = 3;
select * from zerr.e;
drop user zerr cascade;

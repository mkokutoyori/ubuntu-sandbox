set serveroutput on lines 130
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.e (id number constraint epk primary key, mgr number constraint efk references zerr.e (id), n number constraint eck check (n < 100));
create trigger zerr.ear after insert or update or delete on zerr.e for each row begin dbms_output.put_line('after row ' || :old.id || '/' || :new.id); end;
/
create trigger zerr.eas after insert or update or delete on zerr.e begin dbms_output.put_line('after statement'); end;
/
insert into zerr.e select level, level + 1, 1 from dual connect by level < 3 union all select 3, null, 1 from dual;
insert into zerr.e select level + 10, level + 11, 1 from dual connect by level < 3;
insert into zerr.e values (20, 20, 1);
insert into zerr.e values (21, 22, 1);
insert into zerr.e values (22, null, 100);
insert into zerr.e values (3, null, 1);
update zerr.e set id = id + 1, mgr = mgr + 1;
update zerr.e set mgr = 77 where id = 3;
delete from zerr.e where id = 3;
delete from zerr.e where id in (2, 3);
delete from zerr.e;
rollback;
create table zerr.d (id number constraint dpk primary key, eid number constraint dfk references zerr.e (id));
insert into zerr.e values (1, null, 1);
insert into zerr.d values (1, 1);
delete from zerr.e;
update zerr.e set id = 5;
create or replace trigger zerr.ear after delete on zerr.e for each row begin delete from zerr.d where eid = :old.id; dbms_output.put_line('cleaned ' || sql%rowcount); end;
/
delete from zerr.e;
rollback;
create or replace trigger zerr.ear after insert on zerr.d for each row begin insert into zerr.e values (:new.eid, null, 1); end;
/
insert into zerr.d values (7, 7);
rollback;
create or replace function zerr.f return number is n number; begin select 1/0 into n from dual; return n; end;
/
declare n number; begin select zerr.f into n from dual; exception when others then dbms_output.put_line(sqlerrm); dbms_output.put_line(dbms_utility.format_error_backtrace); end;
/
drop user zerr cascade;

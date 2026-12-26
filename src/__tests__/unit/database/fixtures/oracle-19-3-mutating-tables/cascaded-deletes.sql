set serveroutput on lines 130
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.p (id number primary key);
create table zerr.c (id number primary key, pid number references zerr.p (id) on delete cascade);
create table zerr.g (id number primary key, cid number references zerr.c (id) on delete cascade);
create table zerr.s (id number primary key, pid number constraint sfk references zerr.p (id) on delete set null);
insert into zerr.p select level from dual connect by level < 4;
insert into zerr.c select level, mod(level, 2) + 1 from dual connect by level < 6;
insert into zerr.g select level, level from dual connect by level < 6;
insert into zerr.s select level, 1 from dual connect by level < 3;
commit;
begin
  for t in (select column_value n from table(sys.odcivarchar2list('p','c','g','s'))) loop
    execute immediate 'create trigger zerr.'||t.n||'bs before insert or update or delete on zerr.'||t.n||' begin dbms_output.put_line('''||t.n||' before statement''); end;';
    execute immediate 'create trigger zerr.'||t.n||'br before insert or update or delete on zerr.'||t.n||' for each row begin dbms_output.put_line('''||t.n||' before row '' || :old.id); end;';
    execute immediate 'create trigger zerr.'||t.n||'ar after insert or update or delete on zerr.'||t.n||' for each row begin dbms_output.put_line('''||t.n||' after row '' || :old.id); end;';
    execute immediate 'create trigger zerr.'||t.n||'xs after insert or update or delete on zerr.'||t.n||' begin dbms_output.put_line('''||t.n||' after statement ''); end;';
  end loop;
end;
/
delete from zerr.p where id = 1;
select count(*) from zerr.g;
select * from zerr.s;
delete from zerr.p;
select count(*) from zerr.g;
rollback;
delete from zerr.p where id = 3;
rollback;
create or replace trigger zerr.cbr before delete on zerr.c for each row begin raise_application_error(-20001, 'keep'); end;
/
delete from zerr.p where id = 1;
create or replace trigger zerr.cbr after delete on zerr.c declare n number; begin select count(*) into n from zerr.p; dbms_output.put_line('parents ' || n); end;
/
delete from zerr.p where id = 1;
rollback;
begin update zerr.p set id = 1/0; exception when others then dbms_output.put_line(sqlerrm); end;
/
create or replace trigger zerr.sbr before update on zerr.s for each row begin raise_application_error(-20001, 'keep'); end;
/
begin update zerr.s set id = 9 where id = 1; exception when others then dbms_output.put_line(sqlerrm); dbms_output.put_line(dbms_utility.format_error_backtrace); end;
/
begin insert into zerr.s values (8, 77); exception when others then dbms_output.put_line(sqlerrm); end;
/
drop user zerr cascade;

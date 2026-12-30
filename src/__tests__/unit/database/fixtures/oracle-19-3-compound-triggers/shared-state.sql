set serveroutput on lines 130
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number constraint ztpk primary key, v varchar2(10), n number);
create table zerr.zl (id number, what varchar2(30));
insert into zerr.zt select level, 'a', level * 10 from dual connect by level < 4;
commit;
create trigger zerr.tb before update on zerr.zt begin null; end;
/
create trigger zerr.tr after update on zerr.zt for each row begin null; end;
/
select trigger_name, trigger_type, before_statement, before_row, after_row, after_statement, instead_of_row, fire_once, base_object_type from dba_triggers where owner = 'ZERR' order by 1;
drop trigger zerr.tb;
drop trigger zerr.tr;
create or replace trigger zerr.tc
for insert or update or delete on zerr.zt
compound trigger
  type t_log is table of zerr.zl%rowtype index by pls_integer;
  logs t_log;
  procedure note(p_id number, p_what varchar2) is
  begin
    logs(logs.count + 1).id := p_id;
    logs(logs.count).what := p_what;
  end;
  before each row is
    delta number := nvl(:new.n, 0) - nvl(:old.n, 0);
  begin
    if updating('N') then note(:new.id, 'n ' || delta); elsif inserting then note(:new.id, 'new'); else note(:old.id, 'gone'); end if;
  end before each row;
  after statement is
  begin
    forall i in 1 .. logs.count insert into zerr.zl values logs(i);
    dbms_output.put_line('logged ' || logs.count);
  end after statement;
end tc;
/
show errors
update zerr.zt set n = n + id;
update zerr.zt set v = 'b' where id = 1;
insert into zerr.zt values (9, 'x', 90);
delete from zerr.zt where id = 2;
merge into zerr.zt using (select 9 id from dual union all select 11 from dual) s on (zt.id = s.id) when matched then update set v = 'm' when not matched then insert values (s.id, 'm', 1);
select * from zerr.zl;
rollback;
select trigger_type, triggering_event, referencing_names, before_statement, before_row, after_row, after_statement, description from dba_triggers where owner = 'ZERR';
select trigger_body from dba_triggers where owner = 'ZERR';
select line, text from dba_source where owner = 'ZERR' and line < 5 order by line;
create or replace trigger zerr.tc for update on zerr.zt compound trigger
  c number := 0;
  before each row is begin
    select count(*) into c from zerr.zt;
  end before each row;
end;
/
update zerr.zt set n = 1;
create or replace trigger zerr.tc for update on zerr.zt compound trigger
  c number := 0;
  after each row is begin
    c := c + 1;
    if c = 2 then raise_application_error(-20005, 'two rows'); end if;
  end after each row;
  after statement is begin
    dbms_output.put_line('rows ' || c);
  exception when others then dbms_output.put_line('caught');
  end after statement;
end;
/
update zerr.zt set n = 1;
update zerr.zt set n = 1 where id = 1;
select sum(n) from zerr.zt;
create or replace trigger zerr.tc for update on zerr.zt referencing new as fresh old as stale compound trigger
  before each row is begin :fresh.v := :stale.v || 'z'; end before each row;
end;
/
update zerr.zt set n = 2 where id = 1;
select v from zerr.zt where id = 1;
create or replace trigger zerr.tc for update on zerr.zt compound trigger
  before each row is begin nosuch := 1; end before each row;
end;
/
show errors
create or replace trigger zerr.tc for update on zerr.zt compound trigger
  before each row is begin null; end after each row;
end;
/
show errors
create or replace trigger zerr.tc for update on zerr.zt compound trigger
  after each row is begin :new.n := 3; end after each row;
end;
/
show errors
create or replace trigger zerr.tc for update on zerr.zt for each row compound trigger
  after each row is begin null; end after each row;
end;
/
create or replace trigger zerr.tc before update on zerr.zt compound trigger
  after each row is begin null; end after each row;
end;
/
rollback;
drop user zerr cascade;

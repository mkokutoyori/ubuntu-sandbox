set serveroutput on lines 130
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number constraint ztpk primary key, v varchar2(10), n number);
insert into zerr.zt values (1, 'a', 10);
insert into zerr.zt values (2, 'b', 20);
create trigger zerr.tr before update on zerr.zt referencing new as nouv old as anc for each row when (nouv.n > anc.n) begin dbms_output.put_line(:anc.n || ' -> ' || :nouv.n); :nouv.v := 'up'; end;
/
update zerr.zt set n = n + 1;
update zerr.zt set n = n - 1;
select * from zerr.zt;
select trigger_name, referencing_names, when_clause from dba_triggers where owner = 'ZERR';
create or replace trigger zerr.tr before update on zerr.zt referencing new as nouv for each row begin dbms_output.put_line(:old.n || ' -> ' || :nouv.n); end;
/
update zerr.zt set n = n + 1;
create or replace trigger zerr.tr before update on zerr.zt referencing new as nouv for each row begin dbms_output.put_line(:new.n); end;
/
show errors
create or replace trigger zerr.tr before update on zerr.zt referencing old anc new nouv for each row begin dbms_output.put_line(:anc.n); end;
/
update zerr.zt set n = n + 1;
create or replace trigger zerr.tr before update on zerr.zt referencing for each row begin null; end;
/
create or replace trigger zerr.tr before update on zerr.zt referencing new as nouv begin null; end;
/
create or replace trigger zerr.tr for update on zerr.zt compound trigger
  type t_ids is table of number index by pls_integer;
  ids t_ids;
  k pls_integer := 0;
  before statement is begin dbms_output.put_line('before statement ' || k); k := 100; end before statement;
  before each row is begin :new.n := :new.n + 1000; dbms_output.put_line('before row ' || :old.id); end before each row;
  after each row is begin k := k + 1; ids(k) := :new.id; dbms_output.put_line('after row ' || :new.n); end after each row;
  after statement is s number; begin select sum(n) into s from zerr.zt; dbms_output.put_line('after statement ' || ids.count || ' ' || k || ' ' || s); end after statement;
end tr;
/
show errors
update zerr.zt set n = n + 1;
update zerr.zt set n = n + 1 where id = 1;
update zerr.zt set n = 0 where id = 99;
select trigger_name, trigger_type, triggering_event, before_statement, before_row, after_row, after_statement from dba_triggers where owner = 'ZERR';
create or replace trigger zerr.tr for insert or delete on zerr.zt compound trigger
  before statement is begin if inserting then dbms_output.put_line('ins'); else dbms_output.put_line('del'); end if; end before statement;
  after each row is begin dbms_output.put_line(:new.id || '/' || :old.id); end after each row;
end;
/
insert into zerr.zt values (3, 'c', 30);
insert into zerr.zt select level + 3, 'x', 1 from dual connect by level < 3;
delete from zerr.zt where id > 2;
create or replace trigger zerr.tr for insert on zerr.zt compound trigger
end;
/
show errors
create or replace trigger zerr.tr for insert on zerr.zt compound trigger
  before statement is begin null; end before statement;
  before statement is begin null; end before statement;
end;
/
show errors
create or replace trigger zerr.tr for insert on zerr.zt compound trigger
  before statement is begin dbms_output.put_line(:new.id); end before statement;
end;
/
show errors
create or replace trigger zerr.tr for insert on zerr.zt compound trigger
  before each row is begin raise_application_error(-20001, 'no'); end before each row;
end;
/
insert into zerr.zt values (30, 'c', 30);
create or replace trigger zerr.tr for update on zerr.zt when (new.n > 5) compound trigger
  after each row is begin dbms_output.put_line('w ' || :new.id); end after each row;
end;
/
update zerr.zt set n = id * 4;
rollback;
drop user zerr cascade;

set lines 160 serveroutput on
create procedure zpf is
begin
 raise no_data_found;
end;
/
create procedure zpg is
begin
 for r in (select 1 n from dual) loop
  zpf;
 end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  zpf;
 end loop;
end;
/
begin
 zpg;
end;
/
begin
 for r in (select 1 n from dual) loop
  for q in (select 1 n from dual) loop
   raise no_data_found;
  end loop;
 end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  for i in 1..2 loop
   dbms_output.put_line(1/(i-1));
  end loop;
 end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  begin
   raise no_data_found;
  exception when others then
   dbms_output.put_line(dbms_utility.format_error_backtrace);
   raise;
  end;
 end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  raise no_data_found;
 end loop;
exception when others then
 dbms_output.put_line(dbms_utility.format_error_backtrace);
 dbms_output.put_line(dbms_utility.format_error_stack);
end;
/
begin
 for r in (select 1 n from dual) loop
  raise no_data_found;
 end loop;
exception when others then
 raise;
end;
/
begin
 for r in (select 1/0 n from dual) loop
  null;
 end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  raise_application_error(-20001,'boo');
 end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  execute immediate 'zork';
 end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  insert into dual values ('abc');
 end loop;
end;
/
drop procedure zpg;
drop procedure zpf;

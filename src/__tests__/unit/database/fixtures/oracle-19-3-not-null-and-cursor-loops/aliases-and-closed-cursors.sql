set lines 160 serveroutput on
declare n number := 5; a varchar2(9) := 'v'; x number; begin
 select 1 n into x from dual; dbms_output.put_line(x);
 select n n into x from dual; dbms_output.put_line(x);
 select max(1) n into x from dual; dbms_output.put_line(x);
 select dummy a into a from dual; dbms_output.put_line(a);
 select 1 as n into x from dual; dbms_output.put_line(x);
 for r in (select level n from dual connect by level < n order by level offset 2 rows) loop dbms_output.put_line(r.n); end loop;
 for r in (select 'q' n, case when n = 5 then n else 0 end a from dual where n = 5) loop dbms_output.put_line(r.n||r.a); end loop;
end;
/
declare cursor c is select 1 n from dual; begin
 if not c%isopen then dbms_output.put_line('shut'); end if;
 dbms_output.put_line(c%rowcount);
end;
/
declare
 cursor c is select 1 n from dual;
 x number;
begin
 for r in c loop
  dbms_output.put_line('in');
  fetch c into x;
 end loop;
end;
/
declare
 cursor c is select 1 n from dual;
begin
 for r in c loop
  close c;
  exit;
 end loop;
 dbms_output.put_line('after');
end;
/
declare
 cursor c is select 1 n from dual;
begin
 for r in c loop
  close c;
  raise no_data_found;
 end loop;
end;
/
declare
 cursor c is
  select 1 n from dual;
begin
 for r in c loop
  open c;
 end loop;
end;
/
declare
 cursor c is select 1 n from dual;
begin
 open c;
exception when others then null;
end;
/
begin
 for r in (select 1 n from dual) loop
  for q in (select 1 n from zork) loop null; end loop;
 end loop;
end;
/

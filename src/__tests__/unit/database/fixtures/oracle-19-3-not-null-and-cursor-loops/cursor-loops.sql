set lines 160 serveroutput on
declare cursor c is select username from all_users where rownum<4; begin
 for r in c loop dbms_output.put_line(c%rowcount); if c%isopen then dbms_output.put_line('open'); end if; end loop;
 if not c%isopen then dbms_output.put_line('closed'); end if;
end;
/
declare cursor c is select username from all_users where rownum<4; begin
 for r in c loop exit when c%rowcount = 2; end loop;
 if not c%isopen then dbms_output.put_line('closed'); end if;
 open c; close c;
 begin for r in c loop raise no_data_found; end loop; exception when no_data_found then if not c%isopen then dbms_output.put_line('closed2'); end if; end;
end;
/
declare cursor c is select 1 n from dual; begin
 open c;
 for r in c loop null; end loop;
end;
/
declare cursor c is select 1 n from dual; begin
 for r in c loop close c; end loop;
end;
/
declare cursor c is select 1 n from dual; x number; begin
 for r in c loop fetch c into x; if c%notfound then dbms_output.put_line('nf'); end if; end loop;
end;
/
begin
 for r in (select 1 n from dual) loop
  raise no_data_found;
 end loop;
end;
/
declare cursor c is select 1 n from dual;
begin
 for r in c loop
  raise no_data_found;
 end loop;
end;
/
declare n number; cursor c is select 1 n from dual; begin for r in c loop n := c%rowcount; end loop; n := c%rowcount; end;
/
declare cursor c is select level l from dual connect by level < 250; begin for r in c loop if c%rowcount in (1,100,101,249) then dbms_output.put_line(r.l||' '||c%rowcount); end if; end loop; end;
/
declare cursor c is select 1 from dual; begin open c; open c; end;
/
declare cursor c(p number) is
 select 1 from dual where 1=p;
begin
 for r in c(1) loop
  open c(1);
 end loop;
end;
/
create procedure zpr is
 cursor c is
  select 1 from dual;
begin
 open c;
 open c;
end;
/
exec zpr
drop procedure zpr;
declare
 cursor c is
  select 1 n from dual;
begin
 for r in c loop
  close c;
 end loop;
end;
/
declare
 cursor c is
  select 1/0 n from dual;
 x number;
begin
 open c;
 fetch c into x;
end;
/
declare
 cursor c is
  select 1/0 n from dual;
begin
 for r in c loop
  null;
 end loop;
end;
/
declare
 cursor c(p number) is
  select p n from dual;
begin
 for r in c('x') loop
  null;
 end loop;
end;
/
declare
 cursor c(p number) is
  select p n from dual;
begin
 open c('x');
end;
/
declare
 cursor c is
  select to_number('x') n from dual union all select 1 from dual;
 type t is table of number; v t;
begin
 open c;
 fetch c bulk collect into v;
end;
/
declare
 cursor c is
  select count(*) n from dual group by 1/0;
begin
 open c;
end;
/
declare
 cursor c is
  select 1 n from dual union all select 2 from dual;
begin
 for r in c loop
  if c%found then dbms_output.put_line('f'||c%rowcount); end if;
  if c%notfound then dbms_output.put_line('nf'); end if;
 end loop;
 if c%found is null then null; end if;
end;
/
declare
 cursor c is
  select 1 n from dual;
begin
 for r in c loop
  begin close c; exception when others then dbms_output.put_line(sqlerrm); end;
 end loop;
 dbms_output.put_line('end');
end;
/

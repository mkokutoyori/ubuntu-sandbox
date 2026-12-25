set lines 150 pages 0 tab off feedback off long 3000 serveroutput on
variable x number
variable longname number
variable s varchar2(30)
create table bind_t(n number, t varchar2(30)) tablespace users;
begin select count(*) into :longname from nowhere; end;
/
begin select count(*), 1 into :x, :x from nowhere; end;
/
begin select count(*), 1 into :x , :longname from nowhere; end;
/
begin select count(*), 1 into :x,:longname from nowhere; end;
/
begin select count(*)  into   :x    from nowhere; end;
/
declare a number; begin select count(*) into a from nowhere; end;
/
declare a number; begin select count(*), 1 into a, :x from nowhere; end;
/
begin select count(*) into :x from bind_t where n = :x and nope = 1; end;
/
begin insert into bind_t values(:x, nope); end;
/
begin insert into bind_t values(:longname, nope); end;
/
begin insert into bind_t values(:x,nope(1)); end;
/
begin insert into bind_t values(:x,:x,nope); end;
/
begin update bind_t set n = :x, t = nope; end;
/
begin delete from bind_t where n = :longname and nope = :x; end;
/
begin delete from bind_t where n = :x or nope = :x; end;
/
begin
  select n
    into :x
    from bind_t
   where nope = 1;
end;
/
begin
  select n
    into :x from nowhere
   where nope = 1;
end;
/
begin
  update bind_t set n = :x, t = 'a' where n = :longname
   and nope = 1;
end;
/
begin for r in (select n from bind_t where n<:x and nope=1) loop null; end loop; end;
/
begin insert into bind_t select :x, 'a' from nowhere; end;
/
begin insert into bind_t(n,nope) values(:x, 1); end;
/
begin update bind_t set n = :x where nope = 1 returning n into :x; end;
/
begin select n, t into :x from bind_t; end;
/
begin select n, t into :longname from bind_t; end;
/
declare a number := 1; begin delete from bind_t where n = a and nope = 1; end;
/
drop table bind_t purge;
create table bind_u(n number) tablespace users;
begin :x := zorg; end;
/
begin :x := 1; zorg; end;
/
begin insert into bind_u values(:x); zorg; end;
/
begin select count(*) into :x from nowhere; end;
/
begin :x := 1; insert into bind_u values(:x); insert into nowhere values(:x); end;
/
begin :s := 'a'; :x := :s; end;
/
begin :zz := 1; end;
/
begin null; :x := 1 end;
/
begin insert into bind_u values(:nope); end;
/
begin :x := 5; insert into bind_u values(:x); insert into bind_u select :x+1 from dual; end;
/
select n from bind_u order by 1;
rollback;
select sql_text from v$sql where sql_text like 'INSERT INTO BIND_U%' order by 1;
select sql_text from v$sql where sql_text like 'begin :x := 5; insert into bind_u%';
begin :x := 1/0; end;
/
begin
  :x := 1;
  :x := nope(:x);
end;
/
begin x := 1; end;
/
declare x number := 3; begin :x := x + 1; end;
/
print x
exec :x := zorg
drop table bind_u purge;

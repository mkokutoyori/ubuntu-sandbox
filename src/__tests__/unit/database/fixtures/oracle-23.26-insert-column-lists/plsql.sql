set feedback off serveroutput on tab off
create table t88 (n number, s varchar2(10));
declare
  n number := 7; s varchar2(10) := 'b';
begin
  insert into t88 (n, s) values (n, s);
  insert into t88 t (t.n, s) values (n + 1, 'c');
  insert all into t88 (n, s) values (n + 2, s) into t88 (s, n) values (s, n + 3) select 1 from dual;
  merge into t88 d using (select n + 10 as k from dual) src on (d.n = src.k)
    when not matched then insert (n, s) values (src.k, 'm');
  dbms_output.put_line('rows ' || sql%rowcount);
end;
/
select n, s from t88 order by n;
drop table t88 purge;
exit

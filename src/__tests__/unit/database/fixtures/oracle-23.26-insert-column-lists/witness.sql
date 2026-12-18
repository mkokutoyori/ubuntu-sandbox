set feedback off serveroutput on tab off
create table t88 (n number, s varchar2(10));
declare
  v number := 7; w varchar2(10) := 'b';
begin
  insert into t88 (n, s) values (v, w);
  insert into t88 values (v + 1, w);
  update t88 set n = n + v where s = w and n = 8;
  dbms_output.put_line('rows ' || sql%rowcount);
end;
/
insert into t88 (n, n) values (8, 'k');
insert into t88 (s, n, s) values ('a', 8, 'k');
insert into t88 (q, s) values (1, 'a');
insert into t88 (s, n) values ('xxxxxxxxxxxxxxx', 1);
select n, s from t88 order by n;
drop table t88 purge;
exit

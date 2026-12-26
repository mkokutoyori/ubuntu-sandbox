set serveroutput on lines 120 feedback on
create function zf(n number) return number is begin dbms_output.put_line('called ' || n); return n; end;
/
select zf(1) from dual;
select zf(level) from dual connect by level < 8;
select 1 from dual where zf(2) = 3;
select zf(1/0) from dual;
create or replace function zf(n number) return number is begin dbms_output.put('part ' || n); return n; end;
/
select zf(1) from dual;
select 5 from dual;
begin dbms_output.put_line('!'); end;
/
create or replace function zf(n number) return number is begin dbms_output.put_line('bad ' || n); return 1/0; end;
/
select zf(1) from dual;
begin dbms_output.put_line('x'); end;
/
create table zq as select zf(1) a from dual;
var n number
exec :n := zf(1)
drop function zf;

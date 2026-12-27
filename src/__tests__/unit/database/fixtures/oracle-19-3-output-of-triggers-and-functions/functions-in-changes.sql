set serveroutput on lines 120 feedback on
create function zf(n number) return number deterministic is begin dbms_output.put_line('called ' || n); return n / (n - 9); end;
/
create table zq as select zf(1) a from dual;
insert into zq values (zf(2));
insert into zq values (zf(9));
update zq set a = zf(9);
delete from zq where a = zf(9);
delete from zq where a = zf(3);
insert into zq select zf(4) from dual;
create view zv as select zf(5) x from dual;
select * from zv;
alter table zq add b number default zf(6);
drop table zq purge;
create table zq (a number);
explain plan for select zf(1) from dual;
commit;
set feedback off
select zf(1) from dual;
insert into zq values (zf(8));
set feedback on heading off
select zf(1) from dual;
set heading on
select 1 from dual where zf(1) = 7;
set feedback 6
select zf(1) from dual;
create or replace function zf(n number) return number is begin dbms_output.put_line('part'); dbms_output.put('tail'); return n; end;
/
insert into zq values (zf(8));
begin dbms_output.put_line('a'); dbms_output.put('b'); end;
/
begin dbms_output.put_line('c'); end;
/
create or replace function zf(n number) return number is begin execute immediate 'begin dbms_output.put_line(''inner''); end;'; return n; end;
/
select zf(1) from dual;
begin dbms_output.put_line('a'); execute immediate 'begin dbms_output.put_line(''b''); end;'; dbms_output.put_line('c'); end;
/
declare l varchar2(100); s number; begin insert into zq values (zf(1)); dbms_output.get_line(l, s); dbms_output.put_line('got ' || l || s); end;
/
set serveroutput on size 2000
create or replace function zf(n number) return number is begin dbms_output.put_line(rpad('x', 1500)); return n; end;
/
select zf(1) from dual;
select 1 from dual;
begin dbms_output.disable; end;
/
select zf(1) from dual;
drop function zf;
drop view zv;
drop table zq purge;

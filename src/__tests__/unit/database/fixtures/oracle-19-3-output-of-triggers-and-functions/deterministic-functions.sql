set serveroutput on lines 120 feedback on
create function zf(n number) return number deterministic is begin dbms_output.put_line('called ' || n); return n; end;
/
create function zg(n number) return number is begin dbms_output.put_line('g ' || n); return n; end;
/
create table zq (a number, b number default 3);
insert into zq select mod(level, 2), level from dual connect by level < 6;
select zf(5) from zq;
update zq set a = zf(4);
update zq set a = zf(mod(b, 2));
update zq set a = zg(1) where b < 3;
set arraysize 2
select zf(5) from zq;
select count(zf(5)) from zq;
select zf(5), zf(5) from dual;
declare n number; begin n := zf(1); n := zf(1); select zf(2) into n from dual; select zf(2) into n from dual; end;
/
alter table zq add c number default zg(6);
alter table zq add c number default zork(6);
alter table zq add c number default 1 + zg(6);
alter table zq add c number default zork.zg(6);
alter table zq modify b default zg(6);
create table zr (a number default zg(1));
create table zr (a number default sys.zg(1));
create table zr (a number default dbms_random.value);
alter table zq add c number default a;
alter table zq add c number default zg;
drop function zf;
drop function zg;
drop table zq purge;

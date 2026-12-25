set serveroutput on
create table tm(i interval day to second, y interval year to month);
insert into tm values(interval '1' day, interval '2' month);
insert into tm values(interval '2' day, interval '5' month);
select median(i) a from tm;
select median(y) a from tm;
select interval '1' month * 0.6 a from dual;
select interval '1' month * 1.5 a from dual;
select interval '1' month * 1.4 a from dual;
select interval '7' month / 2 a from dual;
select interval '1' day * 0.3333333333333 a from dual;
select interval '1' day / -3 a from dual;
create table tr as select interval '1' day * 2 a, interval '1' month * 2 b, i+i c, timestamp '2026-01-01 00:00:00' - timestamp '2026-01-01 00:00:00' d, i e, interval '1' day f, interval '100' day(3) g from tm;
desc tr
select * from tr;
begin
 dbms_output.put_line(interval '1' day * 2);
 dbms_output.put_line(interval '1' day + interval '1' day);
 dbms_output.put_line(interval '1' day);
 dbms_output.put_line(interval '1' month * 2);
 dbms_output.put_line(timestamp '2026-01-02 00:00:00' - timestamp '2026-01-01 00:00:00');
 dbms_output.put_line(numtodsinterval(1,'DAY'));
 dbms_output.put_line(interval '3' day / 2);
end;
/
declare i interval day to second := interval '1' day; j interval day(4) to second(2):= i*2; y interval year to month; begin
 dbms_output.put_line(i); dbms_output.put_line(j); dbms_output.put_line(i*2); dbms_output.put_line(i+j); y := interval '3' month*2; dbms_output.put_line(y); end;
/
select extract(day from interval '1' day * 2) a from dual;
select to_char(interval '1' day * 2) a from dual;
select '['||interval '1' day * 2||']' a from dual;
select '['||(interval '1' day * 2)||']' a from dual;
select case when interval '1' day * 2 = interval '48' hour then 'eq' end a from dual;
select max(i)-min(i) a from tm;
select avg(extract(second from i*2)) a from tm;
select sysdate - i from tm where 1=0;
select systimestamp - systimestamp a from dual;
select extract(day from (sysdate - systimestamp)) a from dual;
drop table tm;
drop table tr;
declare n number; begin dbms_output.put_line('['||(-n)||']'); n := 4; dbms_output.put_line(-n); end;
/

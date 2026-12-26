set define off pages 0
select to_char(next_day(date '2020-01-20','MON'),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20','MONDAX'),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20','monday '),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20',' monday'),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20',2),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20',8),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20','2'),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20','TU'),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20','x'),'YYYY-MM-DD') from dual;
alter session set nls_date_language=french;
select to_char(next_day(date '2020-01-20','mar.'),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20','mardi'),'YYYY-MM-DD') from dual;
select to_char(next_day(date '2020-01-20',3),'YYYY-MM-DD') from dual;
create table zd (d date, t timestamp);
alter session set nls_date_format='DD MONTH YYYY';
insert into zd (d) values ('05 AVRIL 2020');
insert into zd (d) values ('05 APRIL 2020');
insert into zd (d) values ('05 AVR. 2020');
select d from zd where d = '05 AVRIL 2020';
select d from zd where d > '01 mars 2020';
select cast('07 MAI 2020' as date) from dual;
update zd set d = '08 JUIN 2020';
select d, d + 1 from zd;
insert into zd (t) values ('05-AVR.-20 10.11.12');
select to_char(t, 'DD MON YYYY') from zd where t is not null;
begin dbms_output.put_line(to_char(to_date('09 AVRIL 2020','DD MONTH YYYY'),'YYYY-MM-DD')); end;
/
set serveroutput on
declare d date; begin d := '09 AVRIL 2020'; dbms_output.put_line(to_char(d,'YYYY-MM-DD')||' '||d); end;
/
declare d date; begin d := '09 APRIL 2020'; dbms_output.put_line(d); end;
/
select to_char(add_months('31 JANVIER 2020', 1),'YYYY-MM-DD') from dual;
select to_char(trunc(to_date('09 AVRIL 2020'),'MONTH'),'YYYY-MM-DD') from dual;
select extract(month from to_date('09 AVRIL 2020')) from dual;
select last_day('09 AVRIL 2020') from dual;
select months_between('09 AVRIL 2020','09 MARS 2020') from dual;
select validate_conversion('09 AVRIL 2020' as date) from dual;
select validate_conversion('09 APRIL 2020' as date) from dual;
select validate_conversion('09 APRIL 2020' as date, 'DD MONTH YYYY', 'nls_date_language=american') from dual;
select to_date('zz' default '09 AVRIL 2020' on conversion error) from dual;
select to_char(to_date('JAN.2020','MM.YYYY','nls_date_language=american'),'YYYY-MM-DD') from dual;
drop table zd;

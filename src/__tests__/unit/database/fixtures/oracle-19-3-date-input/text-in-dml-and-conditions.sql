set define off pages 0 serveroutput on
create table zd (id number, d date, t timestamp);
create table zs (id number, c varchar2(30));
insert into zs values (1, '05-APR-20');
insert into zs values (2, '2020-04-05');
insert into zd (id, d) select id, c from zs where id = 1;
insert into zd (id, t) select id, c from zs where id = 1;
insert into zd (id, d) select id, c from zs;
insert into zd (id, t) select id, c from zs;
insert into zd (id, d) select 3, '2020-04-05' from dual;
insert into zd select 4, '05-APR-20', '06-APR-20' from dual;
insert into zd select 4, 'x', '06-APR-20' from dual;
update zd set d = '2020-04-05' where id = 1;
update zd set d = '07-APR-20', t = '08-APR-20' where id = 1;
update zd set d = (select c from zs where id = 1) where id = 1;
update zd set d = (select c from zs where id = 2) where id = 1;
update zd set t = 'x';
merge into zd using zs on (zd.id = zs.id) when matched then update set d = c;
merge into zd using (select 1 id, '09-APR-20' c from dual) s on (zd.id = s.id) when matched then update set d = s.c, t = s.c when not matched then insert values (9, s.c, s.c);
merge into zd using (select 8 id, '09-APR-20' c from dual) s on (zd.id = s.id) when matched then update set d = s.c when not matched then insert values (s.id, s.c, s.c);
merge into zd using (select 7 id, 'x' c from dual) s on (zd.id = s.id) when matched then update set d = s.c when not matched then insert values (s.id, s.c, s.c);
select id, to_char(d,'YYYY-MM-DD'), to_char(t,'YYYY-MM-DD') from zd order by id, d, t;
select id from zd where d between '2020-01-01' and '31-DEC-20' order by id;
select id from zd where d between '01-JAN-20' and 'x' order by id;
select id from zd where d in ('05-APR-20', '2020-01-01') order by id;
select id from zd where d not in ('05-APR-20') order by id;
select id from zd where t between '01-JAN-20' and '31-DEC-20' order by id;
select id from zd where '05-APR-20' = d order by id;
select zd.id from zd, zs where zd.d = zs.c order by zd.id;
select id from zd where d = to_char(date '2020-04-05') order by id;
select id from zd where d like '%APR%' order by id;
select id from zd where d || '' = '05-APR-20' order by id;
select id from zd where d = 5;
select id from zd where t = 5;
select id from zd where d = null;
select d - '01-APR-20' from zd where id = 4;
select '10-APR-20' - d from zd where id = 4;
select '10-APR-20' + 1 from dual;
select d + '1' from zd where id = 4;
begin insert into zd (id, d) values (20, '2020-04-05'); end;
/
declare c varchar2(30) := '05-APR-20'; begin insert into zd (id, d, t) values (21, c, c); end;
/
declare c varchar2(30) := '2020-04-05'; begin insert into zd (id, d) values (22, c); end;
/
declare d date := date '2020-04-05'; begin insert into zd (id, d, t) values (23, d, d); end;
/
declare t timestamp := timestamp '2020-04-05 10:11:12.5'; begin insert into zd (id, d, t) values (24, t, t); end;
/
declare c varchar2(30) := 'x'; begin update zd set d = c where id = 21; end;
/
declare n number; begin select count(*) into n from zd where d = '05-APR-20'; dbms_output.put_line(n); end;
/
begin dbms_output.put_line(add_months('31-JAN-20', 1)); dbms_output.put_line(last_day('05-APR-20')); dbms_output.put_line(months_between('31-MAR-20','29-FEB-20')); end;
/
begin dbms_output.put_line(add_months('2020-01-31', 1)); end;
/
declare d date; begin d := '2020-01-31'; end;
/
declare t timestamp; begin t := '31-JAN-20'; dbms_output.put_line(t); t := 'x'; end;
/
variable c varchar2(30)
exec :c := '05-APR-20'
insert into zd (id, d, t) values (30, :c, :c);
select id from zd where d = :c order by id;
exec :c := 'x'
insert into zd (id, d) values (31, :c);
select id from zd where d = :c;
create table zdef (d date default '05-APR-20', t timestamp default '05-APR-20', x number);
insert into zdef (x) values (1);
select x, to_char(d,'YYYY-MM-DD'), to_char(t,'YYYY-MM-DD') from zdef;
create table zdef2 (d date default 'x', x number);
insert into zdef2 (x) values (1);
select id, to_char(d,'YYYY-MM-DD HH24:MI:SS'), to_char(t,'YYYY-MM-DD HH24:MI:SS.FF1') from zd where id >= 20 order by id;
select date '2020-01-01' from dual union select '02-JAN-20' from dual;
drop table zd;
drop table zs;
drop table zdef;
drop table zdef2;

set define off pages 0 tab off
select date '2020-01-01' from dual union all select timestamp '2020-01-02 01:02:03.5' from dual;
select timestamp '2020-01-02 01:02:03.5' from dual;
select timestamp '2020-01-02 01:02:03.5' from dual union all select date '2020-01-01' from dual;
select timestamp '2020-01-02 01:02:03.5' from dual union all select timestamp '2020-01-02 01:02:03.5 +01:00' from dual;
select date '2020-01-01' from dual union all select systimestamp from dual where 1 = 2;
create table zu as select date '2020-01-01' a from dual union all select timestamp '2020-01-02 01:02:03.5' from dual;
desc zu
select * from zu;
drop table zu;
create table zu (d date, t timestamp(3), tz timestamp with time zone, n number);
insert into zu values (date '2020-04-05', timestamp '2020-04-05 10:11:12.123', timestamp '2020-04-05 10:11:12 +02:00', 12);
select n from zu where d like '05-APR%';
select n from zu where t like '05-APR%';
select n from zu where t like '%.123 AM';
select n from zu where tz like '%+02:00';
select n from zu where 'x05-APR-20' like '%' || d;
select n from zu where '05-APR-20' like d;
select n from zu where n like '1%';
select n from zu where regexp_like(d, 'APR');
select instr(d, 'APR'), substr(d, 4, 3), length(d), upper(d), lower(t), replace(d, 'APR', 'x'), lpad(d, 12, '*'), trim(d) from zu;
select concat(d, t), d || t from zu;
select max(d) from (select d from zu union all select t from zu);
drop table zu;

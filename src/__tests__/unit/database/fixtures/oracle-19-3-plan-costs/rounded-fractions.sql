set define off tab off lines 200 feedback off
alter session set nls_timestamp_format='YYYY-MM-DD HH24:MI:SS.FF';
alter session set nls_timestamp_tz_format='YYYY-MM-DD HH24:MI:SS.FF TZR';
create table a (n number, u timestamp(0), v timestamp(3), t timestamp, z timestamp(1) with time zone, l timestamp(2) with local time zone, d date);
insert into a values (1,timestamp '2019-12-31 23:59:59.567891', timestamp '2019-12-31 23:59:59.999567', timestamp '2020-01-01 10:00:00.5678917', timestamp '2020-01-01 10:00:00.56 +02:00', timestamp '2020-01-01 10:00:00.567891', timestamp '2019-12-31 23:59:59.567891');
insert into a (n,u,v,d) values (2,'2019-12-31 23:59:59.5', '2019-12-31 23:59:59.4994', cast(timestamp '2019-12-31 23:59:59.4' as date));
insert into a (n,u) select 3, timestamp '2020-01-01 10:00:00.5' from dual;
update a set v = timestamp '2020-01-01 10:00:00.99951' where n = 3;
select n,u from a order by n;
select n,v from a order by n;
select t,z from a where n = 1;
select l from a where n = 1;
select n,to_char(d,'YYYY-MM-DD HH24:MI:SS') d from a order by n;
select cast(timestamp '2019-12-31 23:59:59.995' as timestamp(2)) c from dual;
select cast(timestamp '2019-12-31 23:59:59.95 +01:00' as timestamp(1) with time zone) c from dual;
select to_char(cast(timestamp '2019-12-31 23:59:59.95' as date),'YYYY-MM-DD HH24:MI:SS') c from dual;
declare x timestamp(2) := timestamp '2019-12-31 23:59:59.995'; begin dbms_output.put_line(x); end;
/
drop table a;

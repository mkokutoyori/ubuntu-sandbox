set define off pages 0 tab off linesize 60
create table zu as select
 coalesce(date '2020-01-01', timestamp '2020-01-02 01:02:03.5') a,
 coalesce(timestamp '2020-01-02 01:02:03.5', date '2020-01-01') b,
 case when 1 = 1 then date '2020-01-01' else timestamp '2020-01-02 01:02:03.5' end c,
 case when 1 = 1 then timestamp '2020-01-02 01:02:03.5' else date '2020-01-01' end d,
 nvl(date '2020-01-01', timestamp '2020-01-02 01:02:03.5') e,
 nvl(cast(null as date), timestamp '2020-01-02 01:02:03.5') f,
 nvl(timestamp '2020-01-02 01:02:03.5', date '2020-01-01') g,
 greatest(date '2020-01-01', timestamp '2020-01-02 01:02:03.5') h,
 greatest(timestamp '2020-01-02 01:02:03.5', date '2020-01-03') i,
 decode(1, 1, date '2020-01-01', timestamp '2020-01-02 01:02:03.5') j,
 decode(1, 2, date '2020-01-01', timestamp '2020-01-02 01:02:03.5') k,
 nvl2(1, date '2020-01-01', timestamp '2020-01-02 01:02:03.5') l,
 coalesce(cast(timestamp '2020-01-02 01:02:03.5' as timestamp(3)), timestamp '2020-01-02 01:02:03.5 +01:00') m,
 case when 1 = 1 then cast(timestamp '2020-01-02 01:02:03.5' as timestamp(3)) else timestamp '2020-01-02 01:02:03.5' end n
from dual;
desc zu
select a from zu;
select c from zu;
select f from zu;
select h from zu;
select i from zu;
select j, k, l from zu;
drop table zu;

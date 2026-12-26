set define off tab off
create table zag (id number, grp number, d date, t timestamp, v varchar2(10));
insert into zag values (1, 1, date '2026-01-18', timestamp '2026-01-18 15:30:00', '12');
insert into zag values (2, 1, date '2026-02-19', timestamp '2026-02-19 16:45:10', '7');
insert into zag values (3, 2, null, null, null);
select to_char(max(d),'DD/MM HH24:MI:SS') a, to_char(min(t),'HH24:MI:SS') b from zag;
select grp, to_char(max(d),'YYYY') a, to_char(max(id),'0009') b from zag group by grp order by grp;
select to_char(nvl(max(d), date '2020-01-01'),'YYYY') a from zag where id = 3;
select to_char(trunc(max(d),'MM'),'DD/MM/YYYY') a from zag;
select to_char(max(v),'0009') a from zag;
select to_char(max(d) over (),'YYYY-MM') a, to_char(sum(id) over (order by id),'009') b from zag order by id;
select extract(year from max(d)) y, add_months(max(d),1) m from zag;
select case when max(d) > date '2026-01-01' then 'oui' else 'non' end a from zag;
select dump(max(d)) a, dump(max(v)) b from zag;
select to_char(max(sysdate) - max(sysdate),'0') z from dual;
select max(d) + 1 a, max(t) - min(t) b from zag;
select to_char(max(d), 'YYYY') || '-' || max(v) a from zag having max(d) is not null;
drop table zag purge;

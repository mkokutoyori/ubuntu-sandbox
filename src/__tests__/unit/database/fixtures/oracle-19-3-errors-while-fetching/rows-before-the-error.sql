set lines 120 feedback on pages 50
create function zf(n number, bad number) return number is begin if n = bad then raise_application_error(-20001, 'row ' || n); end if; return n; end;
/
create table zt as select level id from dual connect by level < 60;
select zf(level, 2) x from dual connect by level < 40;
select zf(level, 15) x from dual connect by level < 40;
select zf(level, 16) x from dual connect by level < 40;
select zf(level, 17) x from dual connect by level < 40;
select zf(level, 31) x from dual connect by level < 40;
select zf(id, 17) x from zt;
set arraysize 5
select zf(id, 5) x from zt;
select zf(id, 6) x from zt;
select zf(id, 7) x from zt;
select zf(id, 11) x from zt;
select zf(id, 12) x from zt;
set arraysize 2
select zf(id, 2) x from zt;
select zf(id, 3) x from zt;
select zf(id, 4) x from zt;
select zf(id, 5) x from zt;
set arraysize 1
select zf(id, 2) x from zt;
select zf(id, 3) x from zt;
select zf(id, 4) x from zt;
select zf(id, 5) x from zt;
select zf(id, 6) x from zt;
set arraysize 5
select id from zt where zf(id, 8) > 0;
select id from zt where zf(id, 8) > 7;
select zf(id, 8) x from zt order by id;
select id from zt where zf(id, 8) > 0 order by id;
select sum(zf(id, 8)) x from zt;
select id, sum(zf(id, 8)) x from zt group by id;
select distinct zf(id, 8) x from zt;
select zf(id, 8) x from zt union all select 1 from dual;
select id, row_number() over (order by zf(id, 8)) x from zt;
select x from (select zf(id, 8) x from zt) where rownum < 8;
select x from (select zf(id, 8) x from zt) where rownum < 9;
select zf(id, 8) x from zt fetch first 7 rows only;
select 1/(id-8) x from zt;
select to_number(decode(id, 8, 'q', '1')) x from zt;
select (select 1 from zt b where b.id < decode(a.id, 8, 5, 2)) x from zt a;
select a.id from zt a join zt b on b.id = zf(a.id, 8);
set feedback off
select zf(id, 8) x from zt;
set feedback on pages 6
select zf(id, 8) x from zt;
set heading off
select zf(id, 8) x from zt;
set pages 6
select zf(id, 8) x from zt;
select zf(id, 1) x from zt;
drop function zf;
drop table zt purge;

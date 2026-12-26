set define off tab off serveroutput on lines 200 pages 100
create user zmv identified by "Zmv#2026x" quota unlimited on users;
grant create session, create table, create procedure, create sequence, create view to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 200 pages 100 long 20000
declare u number; a number;
procedure c(tbs varchar2, len number, n number, pct number) is begin
 dbms_space.create_table_cost(tbs, len, n, pct, u, a); dbms_output.put_line(len||' '||n||' '||pct||': '||u||' '||a); end;
begin
c('USERS', 100, 10000, 10); c('USERS', 100, 10, 10); c('USERS', 500, 100000, 0); c('USERS', 50, 1000000, 10); c('USERS', 9000, 100, 10);
c('SYSTEM', 100, 10000, 10); c('USERS', 20, 5000, 40); c('USERS', 1, 100000, 10); c('USERS', 2, 200000, 20); c('USERS', 100, 0, 10);
end;
/
declare u number; a number; begin dbms_space.create_table_cost('ZNOPE', 100, 10000, 10, u, a); end;
/
create table zi as select level id, rpad('x',50,'x') t from dual connect by level <= 10000;
exec dbms_stats.gather_table_stats(user,'ZI')
declare u number; a number;
procedure c(ddl varchar2) is begin dbms_space.create_index_cost(ddl, u, a); dbms_output.put_line(ddl||': '||u||' '||a); end;
begin
c('create index zi3 on zi(id)'); c('create index zi3 on zi(t)'); c('create index zi3 on zi(t,id)'); c('create unique index zi3 on zmv.zi(id) tablespace users');
end;
/
declare u number; a number; begin dbms_space.create_index_cost('create index zi3 on znope(id)', u, a); end;
/
declare u number; a number; begin dbms_space.create_index_cost('create index zi3 on zi(nope)', u, a); end;
/
create table zh enable row movement as select level id, rpad('x',500,'x') t from dual connect by level <= 5000;
delete from zh where id > 1000;
declare procedure v(target number) is begin
 dbms_output.put_line(target||' '||case when dbms_space.verify_shrink_candidate(user,'ZH','TABLE',target) then 'yes' else 'no' end); end;
begin v(1000); v(400000); v(2000000); v(100000000); end;
/
connect / as sysdba
drop user zmv cascade;

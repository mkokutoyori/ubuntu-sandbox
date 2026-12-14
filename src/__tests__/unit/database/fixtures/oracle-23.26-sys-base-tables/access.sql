set feedback on
alter session set container = FREEPDB1;
create user u77a identified by u77a;
grant create session to u77a;
create user u77b identified by u77b;
grant create session, select any dictionary to u77b;
create user u77c identified by u77c;
grant create session, select_catalog_role to u77c;
create user u77e identified by u77e;
grant create session, select any table to u77e;
connect u77a/u77a@localhost:1521/FREEPDB1
select count(*) from sys.obj$ where rownum <= 1;
select count(*) from sys.tab$ where rownum <= 1;
select count(*) from sys.user$ where rownum <= 1;
select count(*) from sys.aud$ where rownum <= 1;
explain plan for select * from sys.obj$;
connect u77b/u77b@localhost:1521/FREEPDB1
select count(*) from sys.user$ where rownum <= 1;
select count(*) from sys.user_history$ where rownum <= 1;
explain plan for select * from sys.obj$;
explain plan for select * from sys.user$;
connect u77c/u77c@localhost:1521/FREEPDB1
select count(*) from sys.obj$ where rownum <= 1;
select count(*) from sys.col$ where rownum <= 1;
select count(*) from sys.user$ where rownum <= 1;
connect u77e/u77e@localhost:1521/FREEPDB1
select count(*) from sys.obj$ where rownum <= 1;
select count(*) from sys.ind$ where rownum <= 1;
select count(*) from sys.user$ where rownum <= 1;
connect system/oracle@localhost:1521/FREEPDB1
select count(*) from sys.obj$ where rownum <= 1;
select count(*) from sys.user$ where rownum <= 1;
select count(*) from sys.user_history$ where rownum <= 1;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u77a cascade;
drop user u77b cascade;
drop user u77c cascade;
drop user u77e cascade;
exit

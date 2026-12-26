set define off tab off serveroutput on lines 200 pages 100
create user zmv identified by "Zmv#2026x" quota unlimited on users;
grant create session, create table, create procedure, create sequence, create view to zmv;
connect zmv/"Zmv#2026x"
set serveroutput on lines 200 pages 100 long 20000
create or replace procedure sp(s varchar2, k varchar2, p varchar2 := null) is
 u number; ub number; f1 number; b1 number; f2 number; b2 number; f3 number; b3 number; f4 number; b4 number; fu number; fb number;
 tb number; ty number; un number; uy number; lf number; lb number; lu number;
begin
 dbms_space.space_usage(user, s, k, u, ub, f1, b1, f2, b2, f3, b3, f4, b4, fu, fb, p);
 dbms_space.unused_space(user, s, k, tb, ty, un, uy, lf, lb, lu, p);
 dbms_output.put_line(s||p||' unformatted '||u||' fs1 '||f1||' fs2 '||f2||' fs3 '||f3||' fs4 '||f4||'='||b4||' full '||fu||'='||fb||' | total '||tb||'='||ty||' unused '||un||'='||uy||' last '||lu);
end;
/
create or replace procedure un(o varchar2, s varchar2, k varchar2, p varchar2 := null) is
 tb number; ty number; un number; uy number; lf number; lb number; lu number;
begin dbms_space.unused_space(o, s, k, tb, ty, un, uy, lf, lb, lu, p); dbms_output.put_line('total '||tb); end;
/
create table zt (id number);
insert into zt values (1);
create table zp (id number) partition by range (id) (partition p1 values less than (maxvalue));
insert into zp values (1);
commit;
create sequence zs;
create view zv as select 1 a from dual;
exec sp('ZNOPE','TABLE')
exec sp('ZT','INDEX')
exec sp('ZT','ZORGLUB')
exec sp('ZV','VIEW')
exec sp('ZS','SEQUENCE')
exec sp('zt','table')
exec sp('ZT','table')
exec sp('ZT','TABLE','P1')
exec sp('ZP','TABLE')
exec sp('ZP','TABLE PARTITION')
exec sp('ZP','TABLE PARTITION','P3')
exec sp(null,'TABLE')
exec sp('ZT',null)
exec un('ZMV','ZNOPE','TABLE')
exec un('ZMV','ZT','INDEX')
exec un('ZMV','ZT','ZORGLUB')
exec un('ZMV','ZT','TABLE','P1')
exec un('ZMV','ZP','TABLE')
exec un('ZNOPE','ZT','TABLE')
exec un(null,'ZT','TABLE')
exec un('SYS','OBJ$','TABLE')
declare n number; begin dbms_space.free_blocks('ZMV','ZT','TABLE',0,n); dbms_output.put_line(n); end;
/
declare n number; begin dbms_space.free_blocks('ZMV','ZNOPE','TABLE',0,n); dbms_output.put_line(n); end;
/
exec dbms_space.zorglub
exec dbms_space.space_usage('ZMV','ZT','TABLE')
connect / as sysdba
drop user zmv cascade;

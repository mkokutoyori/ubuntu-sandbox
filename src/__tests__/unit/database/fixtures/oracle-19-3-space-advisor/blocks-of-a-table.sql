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
create table zempty (id number);
exec sp('ZEMPTY','TABLE')
create table zc (id number, t varchar2(500));
insert into zc values (1,rpad('x',500,'x'));
exec sp('ZC','TABLE')
insert into zc select level, rpad('x',500,'x') from dual connect by level <= 9;
exec sp('ZC','TABLE')
insert into zc select level, rpad('x',500,'x') from dual connect by level <= 100;
exec sp('ZC','TABLE')
truncate table zc;
exec sp('ZC','TABLE')
begin for i in 1..14 loop
 execute immediate 'truncate table zc drop all storage';
 insert into zc select level, rpad('x',500,'x') from dual connect by level <= i;
 sp('ZC','TABLE');
end loop; end;
/
create table zd100 as select level id, rpad('x',500,'x') t from dual connect by level <= 100;
exec sp('ZD100','TABLE')
create table zd5000 as select level id, rpad('x',500,'x') t from dual connect by level <= 5000;
exec sp('ZD5000','TABLE')
create table zc5000 (id number, t varchar2(500));
insert into zc5000 select level, rpad('x',500,'x') from dual connect by level <= 5000;
exec sp('ZC5000','TABLE')
create table zq as select level id, rpad('x',500,'x') t from dual connect by level <= 1400;
delete from zq where mod(id,14) in (0,1) and id <= 280;
delete from zq where mod(id,14) in (0,1,2,3,4) and id between 281 and 560;
delete from zq where mod(id,14) in (0,1,2,3,4,5,6,7) and id between 561 and 840;
delete from zq where mod(id,14) in (0,1,2,3,4,5,6,7,8,9,10,11) and id between 841 and 1120;
exec sp('ZQ','TABLE')
delete from zd5000;
exec sp('ZD5000','TABLE')
create table zp (id number, t varchar2(500)) partition by range (id) (partition p1 values less than (1000), partition p2 values less than (maxvalue));
insert into zp select level, rpad('x',500,'x') from dual connect by level <= 1500;
declare u number; ub number; f1 number; b1 number; f2 number; b2 number; f3 number; b3 number; f4 number; b4 number; fu number; fb number; begin
for p in 1..2 loop
dbms_space.space_usage(user, 'ZP', 'TABLE PARTITION', u, ub, f1, b1, f2, b2, f3, b3, f4, b4, fu, fb, 'P'||p);
dbms_output.put_line('P'||p||' fs1 '||f1||' fs2 '||f2||' fs3 '||f3||' full '||fu||' formatted or not '||(u + f1 + f2 + f3 + f4 + fu));
end loop; end;
/
create table zpk (id number primary key, t varchar2(100));
exec sp('ZPK','TABLE')
declare n varchar2(30); begin select index_name into n from user_indexes where table_name = 'ZPK'; execute immediate 'alter index "'||n||'" rename to zpki'; end;
/
exec sp('ZPKI','INDEX')
insert into zpk values (1,'x');
exec sp('ZPKI','INDEX')
commit;
connect / as sysdba
drop user zmv cascade;

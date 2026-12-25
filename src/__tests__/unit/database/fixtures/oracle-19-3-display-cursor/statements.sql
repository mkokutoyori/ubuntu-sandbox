set lines 130 pages 0 tab off verify off
create table vt(x number constraint vtpk primary key, y varchar2(20));
create table vu(x number, z varchar2(10));
insert into vt select level, 'a' from dual connect by level<=100;
insert into vu select level, 'b' from dual connect by level<=50;
commit;
exec dbms_stats.gather_table_stats(user,'VT');
exec dbms_stats.gather_table_stats(user,'VU');
select * from table(dbms_xplan.display_cursor);
select /* swz3 */ y from vt where x=5;
select * from table(dbms_xplan.display_cursor);
select * from table(dbms_xplan.display_cursor(format=>'BASIC'));
select /* swz3 */ y from vt where x=7;
select * from table(dbms_xplan.display_cursor(null,null,'BASIC'));
column id new_value sid1
select sql_id id from v$sql where sql_text='select /* swz3 */ y from vt where x=5';
select * from table(dbms_xplan.display_cursor('&sid1'));
select * from table(dbms_xplan.display_cursor('&sid1',0));
select * from table(dbms_xplan.display_cursor('&sid1',7));
select * from table(dbms_xplan.display_cursor('zzzzzzzzzzzzz'));
select * from table(dbms_xplan.display_cursor('zzzzzzzzzzzzz',0));
select * from table(dbms_xplan.display_cursor('&sid1',0,'ZORG'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'SERIAL'));
insert /* swz3 */ into vu values(1000,'c');
select * from table(dbms_xplan.display_cursor);
update /* swz3 */ vu set z='d' where x=1000;
select * from table(dbms_xplan.display_cursor);
begin null; end;
/
select * from table(dbms_xplan.display_cursor);
select /* swz3 et un texte bien plus long que la ligne pour voir la coupure du texte de la requete dans la sortie du paquet */ count(*) from vu where x>5;
select * from table(dbms_xplan.display_cursor);
select /* swz3 */ count(*) from vu where x<45 and x>5;
select * from table(dbms_xplan.display_cursor);
select /* swz3 lignes */ count(*)
from vt
where x > 5;
select * from table(dbms_xplan.display_cursor);
set serveroutput on
select /* swz3 */ y from vt where x=9;
select * from table(dbms_xplan.display_cursor);
rollback;
drop table vt;
drop table vu;

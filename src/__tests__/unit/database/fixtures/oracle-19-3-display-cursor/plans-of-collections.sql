set lines 140 pages 0 feedback off tab off
explain plan for select * from table(dbms_xplan.display_cursor);
select * from table(dbms_xplan.display);
explain plan for select plan_table_output p from table(dbms_xplan.display) where rownum<4;
select * from table(dbms_xplan.display);
explain plan for select * from table(sys.odcinumberlist(1,2,3));
select * from table(dbms_xplan.display);
explain plan for select 1 from table(dbms_xplan.display) where rownum<4;
select * from table(dbms_xplan.display);
explain plan for select 1 from table(dbms_xplan.display) where rownum<=1000;
select * from table(dbms_xplan.display);
explain plan for select 1 from table(dbms_xplan.display) where rownum<=5000;
select * from table(dbms_xplan.display);
explain plan for select 1 from table(dbms_xplan.display);
select * from table(dbms_xplan.display);
explain plan for select 1 from table(dbms_xplan.display) where plan_table_output='x';
select * from table(dbms_xplan.display);
explain plan for select count(*) from table(dbms_xplan.display);
select * from table(dbms_xplan.display);

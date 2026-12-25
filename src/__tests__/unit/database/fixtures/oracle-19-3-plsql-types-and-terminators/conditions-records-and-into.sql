set lines 160 serveroutput on
begin if 'a' then null; end if; end;
/
begin if 1 = 1 then null; elsif 2 then null; end if; end;
/
begin while 1 loop null; end loop; end;
/
declare n number; begin if n then null; end if; end;
/
declare b boolean; begin if b then null; end if; if not b then null; end if; dbms_output.put_line('ok'); end;
/
declare b boolean; begin dbms_output.put_line('x' || b); end;
/
declare s varchar2(10); begin s := 'a' || true; end;
/
begin dbms_output.put_line((1=1) || 'x'); end;
/
declare n number; begin n := 1 = 1; end;
/
declare b boolean; begin b := 1; end;
/
declare b boolean; begin b := 'x'; end;
/
declare b boolean := 5; begin null; end;
/
begin loop exit when 1; end loop; end;
/
begin if null then null; end if; dbms_output.put_line('null ok'); end;
/
begin for r in (select dummy d, 1 from dual) loop dbms_output.put_line(r.d); dbms_output.put_line(r.dummy); end loop; end;
/
begin for r in (select * from dual) loop dbms_output.put_line(r.zz); end loop; end;
/
begin for r in (select count(*) from dual) loop dbms_output.put_line(r.zz); end loop; end;
/
declare cursor c is select dummy x from dual; begin for r in c loop dbms_output.put_line(r.dummy); end loop; end;
/
declare cursor c is select dummy x from dual; r c%rowtype; begin r.nope := 1; end;
/
begin for r in (select dummy from dual) loop r.dummy := 'y'; end loop; end;
/
begin for r in (select username, d.* from all_users u, dual d where rownum=1) loop dbms_output.put_line(r.dummy); dbms_output.put_line(r.user_id); end loop; end;
/
begin select into from dual; end;
/
begin select 1, into from dual; end;
/
begin select 1 into where dummy='x'; end;
/
declare n number; begin select 1 into n, from dual; end;
/
declare n number; begin select 1 into n; end;
/
begin execute immediate 'begin null'; end;
/
begin execute immediate 'declare n number; begin null; end'; end;
/
begin execute immediate 'begin null; end;'; dbms_output.put_line('ok'); end;
/
begin execute immediate 'create or replace procedure hjp is begin null; end'; end;
/
select status from user_objects where object_name='HJP';
select line,position,text from user_errors where name='HJP';
drop procedure hjp;
begin dbms_output.put_line(case when 1 then 'a' end); end;
/
begin dbms_output.put_line(nvl(true,'x')); end;
/

set serveroutput on lines 120
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number constraint ztpk primary key, v varchar2(3));
create trigger zerr.ztt before insert or update or delete on zerr.zt for each row begin dbms_output.put_line('row ' || :new.id || :old.id); end;
/
create trigger zerr.zts after insert or update or delete on zerr.zt begin dbms_output.put_line('statement'); end;
/
insert into zerr.zt values (1, 'a');
insert into zerr.zt values (1, 'a');
insert into zerr.zt values (2, 'long');
begin dbms_output.put_line('before'); insert into zerr.zt values (2, 'b'); dbms_output.put_line('after'); end;
/
begin dbms_output.put_line('before'); insert into zerr.zt values (2, 'b'); dbms_output.put_line('after'); end;
/
merge into zerr.zt using (select 2 id from dual) s on (zt.id = s.id) when matched then update set v = 'x';
create function zerr.zf(n number) return number is begin dbms_output.put_line('called ' || n); return n; end;
/
select zerr.zf(1) from dual;
select zerr.zf(id) from zerr.zt;
update zerr.zt set v = zerr.zf(3);
declare n number; begin select zerr.zf(4) into n from dual; dbms_output.put_line(n); end;
/
set serveroutput off
update zerr.zt set v = 'o';
set serveroutput on
select 1 from dual;
begin dbms_output.put_line('next'); end;
/
set feedback off
delete from zerr.zt;
set feedback on
rollback;
create procedure zerr.zp is begin dbms_output.put_line('in p'); update zerr.zt set v = 'p'; end;
/
insert into zerr.zt values (4, 'd');
exec zerr.zp
call zerr.zp();
rollback;
drop user zerr cascade;

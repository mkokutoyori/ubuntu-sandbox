set serveroutput on
create function zok return boolean is begin return true; end;
/
begin if zok then dbms_output.put_line('called'); end if; end;
/
begin if zok() then dbms_output.put_line('called'); end if; end;
/
declare b boolean; begin b := zok; if b then dbms_output.put_line('b'); end if; b := not zok; if not b then dbms_output.put_line('c'); end if; end;
/
declare n number; begin n := zok; end;
/
begin dbms_output.put_line(zok); end;
/
create function zon return number is begin return 7; end;
/
declare n number; begin n := zon + zon; dbms_output.put_line(n); end;
/
begin if zon then null; end if; end;
/
declare b boolean; begin b := zon; end;
/
begin if zon > 5 and zok then dbms_output.put_line('d'); end if; end;
/
drop function zok;
drop function zon;

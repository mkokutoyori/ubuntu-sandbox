set lines 200
begin if zorg then zorg2; end if; end;
/
declare v number := zorg; begin if v > 1 then zorg2; else zorg3; end if; end;
/
begin if 1=1 then zorg2; elsif zorg then zorg3; else zorg4; end if; end;
/
begin while zorg loop zorg2; end loop; end;
/
begin for i in 1..zorg loop zorg2; end loop; end;
/
begin for r in zorg loop zorg2; end loop; end;
/
begin for r in (select a from nope) loop zorg2; end loop; end;
/
begin case zorg when 1 then zorg2; end case; end;
/
begin case when zorg then zorg2; when 1=1 then zorg3; end case; end;
/
declare w hr.nope; begin null; end;
/

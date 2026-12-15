set feedback off tab off
begin raise_application_error(-20001, 'w0 w1 w2 w3 w4 w5 w6 w7 w8 w9 w10 w11 w12 w13 w14 w15 w16 w17 w18 w1'); end;
/
begin raise_application_error(-20001, 'w0 w1 w2 w3 w4 w5 w6 w7 w8 w9 w10 w11 w12 w13 w14 w15 w16 w17 w18 w19'); end;
/
begin raise_application_error(-20001, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon'); end;
/
set wrap off
begin raise_application_error(-20001, 'w0 w1 w2 w3 w4 w5 w6 w7 w8 w9 w10 w11 w12 w13 w14 w15 w16 w17 w18 w19z'); end;
/
set wrap on linesize 40
begin raise_application_error(-20001, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon'); end;
/
select nosuch_column_with_a_very_long_name_x from dual;
set linesize 30
frobnicate alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho
set linesize 200
begin raise_application_error(-20001, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon'); end;
/
exit

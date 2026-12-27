set lines 100
create table zsh1 sharing=none (a number);
create table zsh2 sharing=metadata (a number);
create table zsh3 sharing=zorg (a number);
create table zsh4 sharing none (a number);
create table zsh5 (a number) sharing=none;
drop table zsh1;
drop table zsh2;

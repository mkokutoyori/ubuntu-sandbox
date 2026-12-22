export const CRONTAB_BINARY = '/usr/bin/crontab';
export const CRONTABS_DIRECTORY = '/var/spool/cron/crontabs';
export const CRONTAB_GROUP = 'crontab';
export const CRONTAB_HEADER_LINES = 3;
export const CRONTAB_RCSID = '$Id: crontab.c,v 2.13 1994/01/17 03:20:37 vixie Exp $';
export const NEW_CRONTAB_HELP =
  "# Edit this file to introduce tasks to be run by cron.\n" +
  "# \n" +
  "# Each task to run has to be defined through a single line\n" +
  "# indicating with different fields when the task will be run\n" +
  "# and what command to run for the task\n" +
  "# \n" +
  "# To define the time you can provide concrete values for\n" +
  "# minute (m), hour (h), day of month (dom), month (mon),\n" +
  "# and day of week (dow) or use '*' in these fields (for 'any').\n" +
  "# \n" +
  "# Notice that tasks will be started based on the cron's system\n" +
  "# daemon's notion of time and timezones.\n" +
  "# \n" +
  "# Output of the crontab jobs (including errors) is sent through\n" +
  "# email to the user the crontab file belongs to (unless redirected).\n" +
  "# \n" +
  "# For example, you can run a backup of all your user accounts\n" +
  "# at 5 a.m every week with:\n" +
  "# 0 5 * * 1 tar -zcf /var/backups/home.tgz /home/\n" +
  "# \n" +
  "# For more information see the manual pages of crontab(5) and cron(8)\n" +
  "# \n" +
  "# m h  dom mon dow   command\n";

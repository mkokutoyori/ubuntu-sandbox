export interface DgmgrlHelpTopic {
  readonly command: string;
  readonly description: string;
  readonly syntax: readonly string[];
}

const DGMGRL_HELP: readonly DgmgrlHelpTopic[] = [
  {
    command: '@',
    description: 'Execute DGMGRL script file',
    syntax: [
      '  @<script file name>;',
    ],
  },
  {
    command: '!',
    description: 'Host operating system command',
    syntax: [
      '  ! <operating system command>;',
    ],
  },
  {
    command: '/',
    description: 'Repeat the last command',
    syntax: [
      '  / ;',
    ],
  },
  {
    command: '--',
    description: 'Comment to be ignored by DGMGRL',
    syntax: [
      '  REM [<comment>];',
    ],
  },
  {
    command: 'add',
    description: 'Adds a member to the broker configuration',
    syntax: [
      '  ADD { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC } <object name>',
      '    [AS CONNECT IDENTIFIER IS <connect identifier>];',
    ],
  },
  {
    command: 'connect',
    description: 'Connects to an Oracle database instance',
    syntax: [
      '  CONNECT <username>/<password>[@<connect identifier>] [AS { SYSDBA | SYSDG }]',
      '',
      '  CONNECT <username>[/@<connect identifier>] [AS { SYSDBA | SYSDG }]',
      '',
      '  CONNECT /@<connect identifier> [AS { SYSDBA | SYSDG }]',
      '',
      '  CONNECT / [AS { SYSDBA | SYSDG }]',
      '',
      '  CONNECT',
    ],
  },
  {
    command: 'convert',
    description: 'Converts a database from one type to another',
    syntax: [
      '  CONVERT DATABASE <database name> TO',
      '     { SNAPSHOT STANDBY | PHYSICAL STANDBY };',
    ],
  },
  {
    command: 'create',
    description: 'Creates a broker configuration',
    syntax: [
      '  CREATE CONFIGURATION <configuration name> [AS] ',
      '    PRIMARY DATABASE IS <database name>',
      '    CONNECT IDENTIFIER IS <connect identifier>;',
    ],
  },
  {
    command: 'disable',
    description: 'Disables a configuration, a member, or fast-start failover',
    syntax: [
      '  DISABLE CONFIGURATION;',
      '',
      '  DISABLE { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC }',
      '    <object name>;',
      '',
      '  DISABLE FAST_START FAILOVER [FORCE | CONDITION <condition>];',
    ],
  },
  {
    command: 'edit',
    description: 'Edits a configuration or a member',
    syntax: [
      '  EDIT CONFIGURATION SET PROTECTION MODE [AS] ',
      '    { MaxProtection | MaxAvailability | MaxPerformance };',
      '',
      '  EDIT CONFIGURATION SET PROPERTY <property name> = <value>;',
      '',
      '  EDIT CONFIGURATION RESET PROPERTY <property name>;',
      '',
      '  EDIT CONFIGURATION RENAME TO <new configuration name>;',
      '',
      '  EDIT { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC }',
      '    <object name> SET PROPERTY <property name> = <value>;',
      '',
      '  EDIT { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC }',
      '    <object name> RESET PROPERTY <property name>;',
      '',
      '  EDIT { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC }',
      '    <object name> RENAME TO <new object name>;',
      '',
      '  EDIT DATABASE <database name> SET STATE = <state>',
      '    [WITH APPLY INSTANCE = <instance name>];',
      '',
      '  EDIT INSTANCE <instance name> [ON { DATABASE | FAR_SYNC } <object name>]',
      '    SET AUTO PFILE [ = {<initialization file path> | OFF} ];',
      '',
      '  EDIT INSTANCE <instance name> [ON { DATABASE | FAR_SYNC } <object name>]',
      '    SET PROPERTY <property name> = <value>;',
      '',
      '  EDIT INSTANCE <instance name> [ON { DATABASE | FAR_SYNC } <object name>]',
      '    RESET PROPERTY <property name>;',
      '',
      '  EDIT INSTANCE * ON { DATABASE | FAR_SYNC } <object name>',
      '    SET PROPERTY <property name> = <value>;',
      '',
      '  EDIT INSTANCE * ON { DATABASE | FAR_SYNC } <object name>',
      '    RESET PROPERTY <property name>;',
      '',
      '  EDIT { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC | MEMBER }',
      '    <object name> SET PARAMETER <parameter name> = <value>',
      '                                [ <initialization parameter options> ];',
      '',
      '  EDIT { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC | MEMBER }',
      '    <object name> RESET PARAMETER <parameter name>;',
    ],
  },
  {
    command: 'enable',
    description: 'Enables a configuration, a member, or fast-start failover',
    syntax: [
      '  ENABLE CONFIGURATION;',
      '',
      '  ENABLE { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC }',
      '    <object name>;',
      '',
      '  ENABLE FAST_START FAILOVER [OBSERVE ONLY];',
      '',
      '  ENABLE FAST_START FAILOVER CONDITION <condition>;',
    ],
  },
  {
    command: 'exit',
    description: 'Exits the program',
    syntax: [
      '  EXIT;',
    ],
  },
  {
    command: 'export',
    description: 'Export Data Guard Broker configuration to a file.',
    syntax: [
      '  EXPORT CONFIGURATION [TO <file_name>];',
    ],
  },
  {
    command: 'failover',
    description: 'Changes a standby database to be the primary database',
    syntax: [
      '  FAILOVER TO <standby database name> [IMMEDIATE];',
    ],
  },
  {
    command: 'help',
    description: 'Displays description and syntax for a command',
    syntax: [
      '  HELP [<command>];',
    ],
  },
  {
    command: 'host',
    description: 'Host operating system command',
    syntax: [
      '  host <operating system command>;',
    ],
  },
  {
    command: 'import',
    description: 'Import Data Guard Broker configuration from a file.',
    syntax: [
      '  IMPORT CONFIGURATION FROM <file_name>;',
    ],
  },
  {
    command: 'migrate',
    description: 'Migrate a pluggable database from one configuration to another.',
    syntax: [
      '  MIGRATE PLUGGABLE DATABASE [IMMEDIATE] <pluggable database name>',
      '  TO CONTAINER <container database name>',
      '  USING <XML description file>',
      '  CONNECT AS <username>/<password>@<connect identifier>;',
      '',
      '  MIGRATE PLUGGABLE DATABASE [IMMEDIATE] <pluggable database name>',
      '  TO CONTAINER <container database name>',
      '  USING <XML description file>',
      '  CONNECT AS <username>/@<connect identifier>;',
      '',
      '  MIGRATE PLUGGABLE DATABASE [IMMEDIATE] <pluggable database name>',
      '  TO CONTAINER <container database name>',
      '  USING <XML description file>',
      '  CONNECT AS /@<connect-identifier>;',
      '',
      '  MIGRATE PLUGGABLE DATABASE [IMMEDIATE] <pluggable database name>',
      '  TO CONTAINER <container database name>',
      '  USING <XML description file>;',
    ],
  },
  {
    command: 'quit',
    description: 'Exits the program',
    syntax: [
      '  QUIT;',
    ],
  },
  {
    command: 'reinstate',
    description: 'Changes a database marked for reinstatement into a viable standby',
    syntax: [
      '  REINSTATE DATABASE <database name>;',
    ],
  },
  {
    command: 'rem',
    description: 'Comment to be ignored by DGMGRL',
    syntax: [
      '  REM [<comment>];',
    ],
  },
  {
    command: 'remove',
    description: 'Removes a configuration or a member',
    syntax: [
      '  REMOVE CONFIGURATION [PRESERVE DESTINATIONS];',
      '',
      '  REMOVE { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC }',
      '    <object name> [PRESERVE DESTINATIONS];',
      '',
      '  REMOVE INSTANCE <instance name> [ON { DATABASE | FAR_SYNC } <object name>];',
    ],
  },
  {
    command: 'set',
    description: 'Set a DGMGRLI CLI property to a specified value',
    syntax: [
      '  SET TIME { ON | OFF };',
      '',
      '  SET ECHO { ON | OFF };',
      '',
      '  SET TRACE_LEVEL { SUPPORT | USER | NONE };',
      '',
      '  SET FAST_START FAILOVER TARGET TO <database name> [NOWAIT];',
      '',
      '  SET MASTEROBSERVER TO <observer name>;',
      '',
      '  SET MASTEROBSERVERHOSTS [FOR configuration group name] TO <host name>; ',
      '',
      '  SET OBSERVERCONFIGFILE=<observer configuration file>;',
    ],
  },
  {
    command: 'show',
    description: 'Displays information about a configuration or a member',
    syntax: [
      '  SHOW ALL;',
      '',
      '  SHOW CONFIGURATION [LAG] [VERBOSE];',
      '',
      '  SHOW CONFIGURATION WHEN PRIMARY IS <database name>;',
      '',
      '  SHOW { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC } [VERBOSE]',
      '    <object name> [<property name>];',
      '',
      '  SHOW { RECOVERY_APPLIANCE | DATABASE | FAR_SYNC | MEMBER } ',
      '    <object name> PARAMETER [<initialization parameter name>];',
      '',
      '  SHOW INSTANCE [VERBOSE] <instance name> [<property name>]',
      '    [ON { DATABASE | FAR_SYNC } <object name>];',
      '',
      '  SHOW FAST_START FAILOVER; ',
      '',
      '  SHOW OBSERVER;',
      '',
      '  SHOW OBSERVERS [FOR <configuration group name>]; ',
      '',
      '  SHOW OBSERVERCONFIGFILE;',
    ],
  },
  {
    command: 'shutdown',
    description: 'Shuts down a currently running Oracle database instance',
    syntax: [
      '  SHUTDOWN [NORMAL | IMMEDIATE | ABORT];',
    ],
  },
  {
    command: 'spool',
    description: 'store input and output of DGMGRL CLI in a file',
    syntax: [
      '  SPOOL; ',
      '',
      '  SPOOL <spool file name> [CREATE | REPLACE | APPEND]; ',
      '',
      '  SPOOL OFF;',
    ],
  },
  {
    command: 'sql',
    description: 'Executes a SQL statement',
    syntax: [
      '  SQL "<SQL statement>";',
    ],
  },
  {
    command: 'start',
    description: 'Starts the fast-start failover observer',
    syntax: [
      '  START OBSERVER [FILE=<observer file>]; ',
      '',
      '  START OBSERVER [<observer name>] ',
      '  [FILE IS <observer file>] ',
      '  [LOGFILE IS <observer log file>] ',
      '  [TRACE_LEVEL IS { USER | SUPPORT }]; ',
      '',
      '  START OBSERVER [<observer name>] ',
      '  IN BACKGROUND ',
      '  [FILE IS <observer file>] ',
      '  [LOGFILE IS <observer log file>] ',
      '  CONNECT IDENTIFIER IS <connect identifier> ',
      '  [TRACE_LEVEL IS { USER | SUPPORT }]; ',
      '',
      '  START OBSERVING [<configuration group name>] ',
      '  [TRACE_LEVEL IS { USER | SUPPORT }];',
    ],
  },
  {
    command: 'startup',
    description: 'Starts an Oracle database instance',
    syntax: [
      '  STARTUP [RESTRICT] [FORCE] [PFILE=<filespec>] ',
      '        [MOUNT | OPEN [READ ONLY|READ WRITE]] [NOMOUNT];',
    ],
  },
  {
    command: 'stop',
    description: 'Stops the fast-start failover observer',
    syntax: [
      '  STOP OBSERVER [<observer name> | ALL]; ',
      '',
      '  STOP OBSERVING [<configuration group name>];',
    ],
  },
  {
    command: 'switchover',
    description: 'Switches roles between a primary and standby database',
    syntax: [
      '  SWITCHOVER TO <standby database name> [WAIT [<timeout in seconds>]];',
    ],
  },
  {
    command: 'validate',
    description: 'Performs an exhaustive set of validations for a member',
    syntax: [
      '  VALIDATE DATABASE [VERBOSE] <database name>;',
      '',
      '  VALIDATE DATABASE [VERBOSE] <database name> DATAFILE <datafile number> ',
      '    OUTPUT=<file name>;',
      '',
      '  VALIDATE DATABASE [VERBOSE] <database name> SPFILE;',
      '',
      '  VALIDATE FAR_SYNC [VERBOSE] <far_sync name> ',
      '    [WHEN PRIMARY IS <database name>];',
      '',
      '  VALIDATE NETWORK CONFIGURATION FOR { ALL | <member name> };',
      '',
      '  VALIDATE STATIC CONNECT IDENTIFIER FOR { ALL | <database name> };',
    ],
  },
];

const COMMAND_COLUMN = 15;

export function dgmgrlHelp(command?: string): string[] | null {
  if (command === undefined) {
    return [
      '', 'The following commands are available:', '', ...DGMGRL_HELP.map((topic) => `${topic.command.padEnd(COMMAND_COLUMN)}${topic.description}`), '',
      'Use "help <command>" to see syntax for individual commands', '',
    ];
  }
  const topic = DGMGRL_HELP.find((known) => known.command === command.toLowerCase());
  return topic === undefined ? null : ['', topic.description, '', 'Syntax:', '', ...topic.syntax, ''];
}

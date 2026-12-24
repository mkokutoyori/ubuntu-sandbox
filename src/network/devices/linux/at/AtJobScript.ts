const NEVER_EXPORTED = ['TERM', 'DISPLAY', '_', 'SHELLOPTS', 'BASH_VERSINFO', 'EUID', 'GROUPS', 'PPID', 'UID'];

export interface AtJobContext {
  readonly uid: number;
  readonly gid: number;
  readonly mailTo: string;
  readonly mailFlag: number;
  readonly umask: number;
  readonly environment: Readonly<Record<string, string>>;
  readonly directory: string;
  readonly commands: string;
}

const quoted = (text: string, plain: RegExp): string =>
  [...text].map((char) => (char === '\n' ? '"\n"' : plain.test(char) ? char : `\\${char}`)).join('');

const isExported = (name: string): boolean =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !NEVER_EXPORTED.some((hidden) => hidden.startsWith(name));

export function atJobScript(job: AtJobContext): string {
  const exports = Object.entries(job.environment).filter(([name]) => isExported(name))
    .map(([name, value]) => `${name}=${quoted(value, /[A-Za-z0-9%/{[\]=}@+#,.:_-]/)}; export ${name}\n`);
  return `#!/bin/sh\n# atrun uid=${job.uid} gid=${job.gid}\n# mail ${job.mailTo} ${job.mailFlag}\n`
    + `umask ${job.umask.toString(8)}\n${exports.join('')}`
    + `cd ${quoted(job.directory, /[A-Za-z0-9/]/)} || {\n\t echo 'Execution directory inaccessible' >&2\n\t exit 1\n}\n`
    + `${job.commands}\n`;
}

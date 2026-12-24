const TEXT_INDENT = ' '.repeat(7);
const OPTION_INDENT = ' '.repeat(14);
const REPORTING = /^(GNU coreutils online help|Full documentation|Report |or available locally)/;

export function manualBodyFromHelp(help: string): string {
  const lines = help.replace(/\n$/, '').split('\n');
  let at = 0;
  while (at < lines.length && (/^Usage:/.test(lines[at]) || /^\s+or:/.test(lines[at]))) at++;
  const described: string[] = [];
  const reporting: string[] = [];
  for (const line of lines.slice(at)) {
    if (REPORTING.test(line)) { reporting.push(TEXT_INDENT + line); continue; }
    const option = /^\s{1,8}(-\S.*?)(?:\s{2,}(\S.*))?$/.exec(line);
    if (option !== null) described.push(TEXT_INDENT + option[1], ...(option[2] === undefined ? [] : [OPTION_INDENT + option[2]]));
    else if (line.trim() === '') described.push('');
    else described.push((/^\s{9,}/.test(line) ? OPTION_INDENT : TEXT_INDENT) + line.trim());
  }
  while (described[0] === '') described.shift();
  while (described.at(-1) === '') described.pop();
  return ['DESCRIPTION', ...described, ...(reporting.length === 0 ? [] : ['', 'REPORTING BUGS', ...reporting])].join('\n');
}

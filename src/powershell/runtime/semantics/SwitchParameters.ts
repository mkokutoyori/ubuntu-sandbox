const SWITCH_WHEREVER_DECLARED: ReadonlySet<string> = new Set([
  'all', 'allmatches', 'append', 'asbytestream', 'ashashtable', 'asjob', 'asplaintext', 'assecurestring', 'autosize', 'casesensitive', 'descending',
  'force', 'hidetableheaders', 'includemanagementtools', 'listavailable', 'noclobber', 'noelement', 'nonewline', 'nonewwindow', 'norestart',
  'notmatch', 'notypeinformation', 'passthru', 'quiet', 'raw', 'recurse', 'restart', 'simplematch', 'stable', 'unique', 'usebasicparsing', 'wait', 'wrap',
]);

export function switchParametersOf(cmdlet: { readonly parameters?: readonly string[]; readonly switchParameters?: readonly string[] }): readonly string[] {
  return [...new Set([
    ...(cmdlet.switchParameters ?? []).map((name) => name.toLowerCase()),
    ...(cmdlet.parameters ?? []).map((name) => name.toLowerCase()).filter((name) => SWITCH_WHEREVER_DECLARED.has(name)),
  ])];
}

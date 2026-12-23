import type { PredefinedSeed } from './absentSwitch';

const BUILTIN_PATTERNS = [
  '*.bat', '*.com', '*.dll', '*.doc', '*.exe', '*.gz', '*.hta', '*.ppt', '*.rar', '*.scr',
  '*.tar', '*.tgz', '*.vb?', '*.wps', '*.xl?', '*.zip', '*.pif', '*.cpl',
];
const EXECUTABLE_TYPES = ['bat', 'exe', 'elf', 'hta'];

export const PREDEFINED_FILE_PATTERNS: Readonly<Record<string, PredefinedSeed>> = {
  '1': {
    settings: { name: ['builtin-patterns'] },
    children: { entries: Object.fromEntries(BUILTIN_PATTERNS.map(pattern => [pattern, {}])) },
  },
  '2': {
    settings: { name: ['all_executables'] },
    children: { entries: Object.fromEntries(EXECUTABLE_TYPES.map(type => [type, { 'filter-type': ['type'], 'file-type': [type] }])) },
  },
};

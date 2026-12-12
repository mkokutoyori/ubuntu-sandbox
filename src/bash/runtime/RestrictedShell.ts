export const RESTRICTED_VARIABLES: readonly string[] = ['SHELL', 'PATH', 'HISTFILE', 'ENV', 'BASH_ENV'];

export const restrictedBuiltin = (builtin: string): string => `bash: ${builtin}: restricted`;

export const restrictedOperand = (builtin: string, operand: string): string => `bash: ${builtin}: ${operand}: restricted`;

export const restrictedCommandName = (name: string): string => `bash: ${name}: restricted: cannot specify \`/' in command names`;

export const restrictedRedirection = (target: string): string => `bash: ${target}: restricted: cannot redirect output`;

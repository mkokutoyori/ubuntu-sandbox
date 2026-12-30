export const SCREEN_PROGRAMS: ReadonlySet<string> = new Set(['nano', 'vi', 'vim', 'less', 'more']);
export const LINKED_SCREEN_COMMAND = /^(?:sudo\s+)?(?:editor|pico|pager|view|ex|rview|rvim)(?:\s|$)/;

const VIM_OPTIONS_BY_NAME: Readonly<Record<string, readonly string[]>> = { view: ['-R'], rview: ['-Z', '-R'], rvim: ['-Z'], ex: ['-e'], vimdiff: ['-d'] };

export function optionsImpliedByName(command: string, name: string): readonly string[] {
  return command === 'vi' || command === 'vim' ? VIM_OPTIONS_BY_NAME[name] ?? [] : [];
}

export const nameOnNftBackend = (name: string): string | null => (/^ip6?tables-nft(?:-save|-restore)?$/.test(name) ? name.replace('-nft', '') : null);

/*
 * MEASURED: from the second line of a session, `env` listed OPTERR=1, OPTIND=1 and PIPESTATUS=0 between HOME and PATH, and the maintainer scripts of a package began with
 * `BASH_VERSINFO: readonly variable`. AUTHORITY: bash 5.2.21, variables.c (initialize_shell_variables, set_if_not): these names are bound without att_exported.
 * DISCRIMINATION: the first two cases fall before; the third is the WITNESS (OPTIND exported by hand does reach env).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('the variables bash binds for itself', () => {
  it('are not in the environment of a program, on the first line or on the next', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    await server.executeCommand('true | false');
    expect((await server.executeCommand('env | cut -d= -f1 | sort')).trim().split('\n')).toEqual(['HOME', 'LANG', 'LOGNAME', 'MAIL', 'PATH', 'PWD', 'SHELL', 'SHLVL', 'TERM', 'USER', '_']);
  });

  it('do not stop the maintainer scripts of a package', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    await server.executeCommand('true');
    expect(await server.executeCommand('apt install vim')).not.toContain('readonly variable');
  });

  it('WITNESS: go there once they are exported', async () => {
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    expect((await server.executeCommand('export OPTIND; env | grep OPT')).trim()).toBe('OPTIND=1');
  });
});

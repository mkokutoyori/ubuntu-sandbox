/*
 * Guard — what one machine loads in the memory of the browser. Each entry of the application that is loaded on demand is bundled with esbuild and the
 * modules it reaches through STATIC imports are read in the metafile; `import()` is not followed, exactly like the browser.
 * Measured on bde9ec9f5: a Linux machine reached 4395 modules and 20.4 MB (the Oracle engine, RMAN, PowerShell, WindowsPC, the Cisco router),
 * a Windows machine 20.4 MB, Linux and Oracle included, the terminal window the sessions of every vendor, and saving a topology 20.0 MB.
 * After the separation: 12.2 MB, 5.1 MB, 0.6 MB and 1.1 MB. Linux has since grown on its own ground (openssl, coreutils, tcpdump...): 13.4 MB, of
 * which 0.2 MB was the message table of Windows reached through the SMB client; without it 13.2 MB. The openconnect client
 * with its DTLS channel then brought it to 14.01 MB, all of it code a Linux machine runs, hence the bound of 14.5.
 * Discriminated on bde9ec9f5: 5 of 6 fall (the witness because the module of
 * Oracle did not exist). The terminals of the network operating systems pass on both: they loaded the Linux editors, not the machine.
 */
import { describe, expect, it } from 'vitest';
import { build, type Metafile } from 'esbuild';

const MEGABYTE = 1024 * 1024;

async function bundled(entry: string): Promise<Metafile> {
  const { metafile } = await build({
    entryPoints: [entry], bundle: true, splitting: true, format: 'esm', outdir: 'unwritten', write: false, metafile: true, minify: true,
    tsconfig: 'tsconfig.app.json', alias: { '@': './src' }, platform: 'browser', external: ['node:*', '*?worker&inline'], logLevel: 'silent',
  });
  return metafile;
}

async function staticReach(entry: string): Promise<{ readonly modules: ReadonlySet<string>; readonly megabytes: number }> {
  const { inputs, outputs } = await bundled(entry);
  const modules = new Set([entry]);
  for (const module of modules) {
    for (const { path, kind } of inputs[module].imports) if (kind !== 'dynamic-import' && path in inputs) modules.add(path);
  }
  let bytes = 0;
  for (const output of Object.values(outputs)) {
    for (const [module, { bytesInOutput }] of Object.entries(output.inputs)) if (modules.has(module)) bytes += bytesInOutput;
  }
  return { modules, megabytes: bytes / MEGABYTE };
}

const ORACLE = ['src/database/oracle/OracleDatabase.ts', 'src/terminal/commands/database.ts', 'src/terminal/subshells/rman/index.ts', 'src/adapters/oracle/oracleEngine.ts'];
const WINDOWS = ['src/network/devices/WindowsPC.ts', 'src/powershell/runtime/PSRuntime.ts'];
const NETWORK_OS = ['src/network/devices/Router.ts', 'src/network/devices/Switch.ts', 'src/network/devices/firewall/Firewall.ts'];
const LINUX = ['src/network/devices/LinuxMachine.ts'];

describe('a machine loads its own platform and nothing else', () => {
  it('a Linux machine loads neither Oracle, nor Windows, nor a router', async () => {
    const { modules, megabytes } = await staticReach('src/network/devices/platforms/linuxPlatform.ts');
    expect([...ORACLE, ...WINDOWS, ...NETWORK_OS].filter((module) => modules.has(module))).toEqual([]);
    expect(megabytes).toBeLessThan(14.5);
  });

  it('its terminal does not bring them back', async () => {
    const { modules, megabytes } = await staticReach('src/terminal/sessions/LinuxTerminalSession.ts');
    expect([...ORACLE, ...WINDOWS, ...NETWORK_OS].filter((module) => modules.has(module))).toEqual([]);
    expect(megabytes).toBeLessThan(14.5);
  });

  it('the terminal window and the saving of a topology name no platform', async () => {
    for (const entry of ['src/components/network/TerminalModal.tsx', 'src/terminal/sessions/TerminalManager.ts', 'src/store/topologySerializer.ts', 'src/store/streamingWorker.ts']) {
      const { modules, megabytes } = await staticReach(entry);
      expect([entry, ...[...ORACLE, ...WINDOWS, ...NETWORK_OS, ...LINUX].filter((module) => modules.has(module))]).toEqual([entry]);
      expect(megabytes).toBeLessThan(1.5);
    }
  });

  it('a Windows machine loads neither Oracle, nor Linux, nor a router', async () => {
    const { modules, megabytes } = await staticReach('src/network/devices/platforms/windowsPlatform.ts');
    expect([...ORACLE, ...LINUX, ...NETWORK_OS].filter((module) => modules.has(module))).toEqual([]);
    expect(megabytes).toBeLessThan(6);
  });

  it('the terminal of a router, of a switch or of a firewall loads neither Linux nor Windows', async () => {
    for (const vendor of ['Cisco', 'Huawei', 'Forti', 'Asa']) {
      const { modules } = await staticReach(`src/terminal/sessions/${vendor}TerminalSession.ts`);
      expect([vendor, ...[...ORACLE, ...LINUX, ...WINDOWS].filter((module) => modules.has(module))]).toEqual([vendor]);
    }
  });

  it('WITNESS: the module of Oracle does reach the engine, so the reading follows the imports', async () => {
    const { modules } = await staticReach('src/adapters/oracle/oracleEngine.ts');
    expect(ORACLE.filter((module) => !modules.has(module))).toEqual([]);
  });
});

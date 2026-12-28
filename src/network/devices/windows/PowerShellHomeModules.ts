import { MODULE_EXPORTS, canonicalCommandName } from './PowerShellModuleExports';

export const PS_HOME = 'C:\\Program Files\\PowerShell\\7';
export const SHARED_MODULES_FOLDER = 'C:\\Program Files\\PowerShell\\Modules';

interface HomeModule {
  readonly name: string;
  readonly version: string;
  readonly implementation: string;
  readonly editions: readonly string[];
}

const nested = (assembly: string): string => `NestedModules = @('${assembly}')`;
const root = (file: string): string => `RootModule = '${file}'`;

const HOME_MODULES: readonly HomeModule[] = [
  { name: 'CimCmdlets', version: '7.0.0.0', implementation: root('Microsoft.Management.Infrastructure.CimCmdlets'), editions: ['Core'] },
  { name: 'Microsoft.PowerShell.Diagnostics', version: '7.0.0.0', implementation: nested('Microsoft.PowerShell.Commands.Diagnostics.dll'), editions: ['Core'] },
  { name: 'Microsoft.PowerShell.Host', version: '7.0.0.0', implementation: nested('Microsoft.PowerShell.ConsoleHost.dll'), editions: ['Core'] },
  { name: 'Microsoft.PowerShell.Management', version: '7.0.0.0', implementation: nested('Microsoft.PowerShell.Commands.Management.dll'), editions: ['Core'] },
  { name: 'Microsoft.PowerShell.Security', version: '7.0.0.0', implementation: nested('Microsoft.PowerShell.Security.dll'), editions: ['Core'] },
  { name: 'Microsoft.PowerShell.Utility', version: '7.0.0.0', implementation: nested('Microsoft.PowerShell.Commands.Utility.dll'), editions: ['Core'] },
  { name: 'Microsoft.WSMan.Management', version: '7.0.0.0', implementation: nested('Microsoft.WSMan.Management.dll'), editions: ['Core'] },
];

function manifestOf(module: HomeModule): string {
  const commands = MODULE_EXPORTS[module.name].map((command) => `'${canonicalCommandName(command)}'`);
  return [
    '@{',
    'Author = "PowerShell"',
    'CompanyName = "Microsoft Corporation"',
    'Copyright = "Copyright (c) Microsoft Corporation."',
    `ModuleVersion = "${module.version}"`,
    `CompatiblePSEditions = @(${module.editions.map((edition) => `"${edition}"`).join(', ')})`,
    'FunctionsToExport = @()',
    `CmdletsToExport = @(${commands.join(', ')})`,
    module.implementation,
    '}',
    '',
  ].join('\r\n');
}

export function homeModuleManifests(): ReadonlyArray<readonly [path: string, content: string]> {
  return HOME_MODULES.map((module) => [`${PS_HOME}\\Modules\\${module.name}\\${module.name}.psd1`, manifestOf(module)] as const);
}

const SNAP_IN_AND_FEATURE_VERSIONS: Readonly<Record<string, string>> = {
  'Microsoft.PowerShell.Core': '7.6.0.500',
  ActiveDirectory: '1.0.1.0',
};

export function moduleVersionOutsideModulePath(module: string): string {
  return SNAP_IN_AND_FEATURE_VERSIONS[module] ?? '';
}

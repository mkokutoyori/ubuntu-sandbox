import type { PSObject } from '../../PSPipeline';
import { renderTable, type TableColumn } from '../../../shells/cli/TextTable';

export const WEBSITE_TYPE = 'Microsoft.IIs.PowerShell.Framework.ConfigurationElement#site';

interface SiteLine { readonly name: string; readonly id: string; readonly state: string; readonly path: string; readonly binding: string }

const COLUMNS: ReadonlyArray<TableColumn<SiteLine>> = [
  { header: 'Name', value: line => line.name },
  { header: 'ID', value: line => line.id },
  { header: 'State', width: 7, value: line => line.state },
  { header: 'Physical Path', width: 29, value: line => line.path },
  { header: 'Bindings', value: line => line.binding },
];

function linesOf(site: PSObject): SiteLine[] {
  const [first = '', ...others] = site.Bindings as unknown as readonly string[];
  const heading = { name: String(site.Name), id: String(site.Id), state: String(site.State), path: String(site.PhysicalPath), binding: first };
  return [heading, ...others.map(binding => ({ name: '', id: '', state: '', path: '', binding }))];
}

export function websiteView(sites: PSObject[]): string | null {
  if (sites.length === 0 || !sites.every(site => (site as Record<string, unknown>).__type === WEBSITE_TYPE)) return null;
  return ['', ...renderTable(sites.flatMap(linesOf), COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}

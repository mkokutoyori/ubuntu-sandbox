import type { LinkedManual } from '../alternatives/ImageAlternatives';
import { MANUAL_PAGES, type ManualPage } from './ManualPages';

const SECTION_ORDER = ['1', 'n', 'l', '8', '3', '2', '5', '4', '9', '6', '7'];
const DESCRIPTION_COLUMN = 20;

export interface CommandManual {
  readonly name: string;
  readonly section: string;
  readonly synopsis: string;
  readonly summary: string;
  readonly body: string;
}

export interface ManualHost {
  commandManual(name: string): CommandManual | null;
  commandNames(): readonly string[];
  linkedManuals(isAsked?: (name: string) => boolean): ReadonlyMap<string, LinkedManual>;
}

const sectionRank = (section: string): number => {
  const rank = SECTION_ORDER.indexOf(section[0]);
  return rank < 0 ? SECTION_ORDER.length : rank;
};

const documentsCommand = ({ section }: ManualPage): boolean => section[0] === '1' || section[0] === '8';
const SHIPPED_COMMAND_PAGES: ReadonlySet<string> = new Set(MANUAL_PAGES.filter(documentsCommand).map((page) => page.name));

export function pageOfCommand(manual: CommandManual): ManualPage {
  return { name: manual.name, section: manual.section, description: manual.summary, manual: '', source: '', date: '', synopsis: [manual.synopsis] };
}

export class ManualDatabase {
  constructor(private readonly host: ManualHost) {}

  pagesNamed(name: string, section: string | null = null): ManualPage[] {
    const linked = this.linkedManual(name);
    const behind = linked === undefined ? [] : this.pagesOf(linked.page, section);
    return behind.length > 0 ? behind : this.pagesOf(name, section);
  }

  private linkedManual(name: string): LinkedManual | undefined {
    return this.host.linkedManuals((asked) => asked === name).get(name);
  }

  fileOf(name: string, page: ManualPage): string {
    const linked = this.linkedManual(name);
    return linked?.page === page.name ? linked.file : `/usr/share/man/man${page.section[0]}/${page.name}.${page.section}.gz`;
  }

  private pagesOf(name: string, section: string | null): ManualPage[] {
    return this.all((candidate) => candidate === name).filter((page) => page.name === name && (section === null || page.section.startsWith(section)))
      .sort((a, b) => sectionRank(a.section) - sectionRank(b.section));
  }

  search(matches: (page: ManualPage) => boolean): ManualPage[] {
    const linked = this.host.linkedManuals();
    const links = [...linked].flatMap(([name, { page }]) => (name === page ? [] : this.pagesOf(page, null).slice(0, 1).map((behind) => ({ ...behind, name }))));
    return [...this.all().filter(({ name }) => linked.get(name)?.page === name || !linked.has(name)), ...links].filter(matches).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.section < b.section ? -1 : 1));
  }

  bodyOf(page: ManualPage): string | null {
    return documentsCommand(page) ? this.host.commandManual(page.name)?.body ?? null : null;
  }

  private all(isWanted: (name: string) => boolean = () => true): ManualPage[] {
    const own = this.host.commandNames().filter((name) => isWanted(name) && !SHIPPED_COMMAND_PAGES.has(name)).flatMap((name) => this.host.commandManual(name) ?? []);
    return [...MANUAL_PAGES, ...own.map(pageOfCommand)];
  }
}

export function whatisLine({ name, section, description }: ManualPage, width: number, long: boolean): string {
  const shown = !long && name.length > width / 2 ? `${name.slice(0, Math.floor(width / 2) - 3)}...` : name;
  const head = `${`${shown} (${section})`.padEnd(DESCRIPTION_COLUMN)} - `;
  const room = width - head.length;
  return head + (!long && description.length > room ? `${description.slice(0, room - 3)}...` : description);
}

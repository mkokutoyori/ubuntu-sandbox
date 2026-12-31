import type { CommandSpec } from '../../CommandTable';
import { asaSpec, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaBgpListHost {
  asPathList(text: string, present: boolean): string;
  communityList(text: string, present: boolean): string;
  communityFormat(on: boolean): string;
  showAsPathLists(name: string | undefined): string;
}

export function asaBgpListFamily(host: () => AsaBgpListHost): CommandSpec[] {
  const list = (id: string, path: readonly string[], description: string, places: string, run: (text: string, present: boolean) => string): CommandSpec => ({
    ...asaSpec(id, [...path, rest('text', places)], description, ['config'], ({ text }) => run(text ?? '', true), ({ text }) => run(text ?? '', false)), undoOmitsArguments: false,
  }) as CommandSpec;
  return [
    list('as-path-access-list', ['as-path', 'access-list'], 'BGP autonomous system path filter', 'Name, permit or deny, and a regular expression', (text, present) => host().asPathList(text, present)),
    list('community-list', ['community-list'], 'Add a community list entry', 'standard or expanded, name or number, permit or deny, and the communities', (text, present) => host().communityList(text, present)),
    asaSpec('bgp-community-new-format', ['bgp-community', 'new-format'], 'Select aa:nn format for BGP community', ['config'], () => host().communityFormat(true), () => host().communityFormat(false)),
    asaSpec('show-as-path-access-list', ['show', 'as-path-access-list', word('name', 'AS path access list name', true)], 'Display the AS path access lists', ASA_ENABLED_MODES, ({ name }) => host().showAsPathLists(name)),
  ];
}

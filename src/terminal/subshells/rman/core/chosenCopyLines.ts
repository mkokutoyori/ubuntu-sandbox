import { controlfileCopyLines, controlfileCopyTable, datafileCopyLines, datafileCopyTable } from './datafileCopyListing';
import type { ChosenCopies } from './copyChoice';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';

export function chosenCopyLines(choice: ChosenCopies, ctx: IRmanOracleContext): string[] {
  return [
    ...choice.missing,
    ...(choice.datafileCopies.length > 0 ? [...(choice.inTypedOrder ? datafileCopyTable : datafileCopyLines)(choice.datafileCopies, ctx), ''] : []),
    ...(choice.controlfileCopies.length > 0 ? [...(choice.inTypedOrder ? controlfileCopyTable : controlfileCopyLines)(choice.controlfileCopies, ctx), ''] : []),
  ];
}

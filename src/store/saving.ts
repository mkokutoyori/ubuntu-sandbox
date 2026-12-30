import { deflatedBytes } from './packedJson';
import { PACKED_FROM_LENGTH, saveContent, type ContentToSave, type SavedContent } from './savedContent';
import { StreamingAside } from './StreamingAside';

export type Save = (wanted: ContentToSave, settle: (saved: SavedContent) => void) => void;

export const saveAtOnce: Save = (wanted, settle) => {
  saveContent(wanted, (bytes, packed) => packed(deflatedBytes(bytes)), settle);
};

export class SavingAside {
  private readonly saving: Promise<void>[] = [];

  private constructor(private readonly aside: StreamingAside) {}

  static async ready(): Promise<SavingAside> {
    return new SavingAside(await StreamingAside.answering());
  }

  readonly save: Save = (wanted, settle) => {
    if (wanted.content.length < PACKED_FROM_LENGTH) saveAtOnce(wanted, settle);
    else this.saving.push(this.aside.saved(wanted).then(settle, () => saveAtOnce(wanted, settle)));
  };

  async settled(): Promise<void> {
    await Promise.all(this.saving);
  }

  close(): void {
    this.aside.close();
  }
}

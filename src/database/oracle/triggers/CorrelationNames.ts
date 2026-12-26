type Image = 'NEW' | 'OLD';

export interface CorrelationBind {
  readonly offset: number;
  readonly correlation: string;
  readonly column: string;
}

const NAME = '[\\w$#\\uE000-\\uEFFF]+';
const COLUMN_BIND = new RegExp(`:(${NAME})\\."?(${NAME})"?`, 'g');
const REFERENCING_NAMES = new RegExp(`\\b(NEW|OLD)\\s+(?:AS\\s+)?(?!(?:NEW|OLD)\\b)"?(${NAME})"?`, 'gi');

const placeholderOf = (image: Image, column: string): string => `TRG_${image}_${column.toUpperCase()}`;

export class CorrelationNames {
  constructor(readonly newName: string = 'NEW', readonly oldName: string = 'OLD') {}

  static declaredIn(referencing: string | undefined): CorrelationNames {
    const names = new Map([...(referencing ?? '').matchAll(REFERENCING_NAMES)].map(declared => [declared[1].toUpperCase(), declared[2].toUpperCase()]));
    return new CorrelationNames(names.get('NEW'), names.get('OLD'));
  }

  get catalogued(): string {
    return `REFERENCING NEW AS ${this.newName} OLD AS ${this.oldName}`;
  }

  imageOf(correlation: string): Image | null {
    const name = correlation.toUpperCase();
    if (name === this.newName) return 'NEW';
    return name === this.oldName ? 'OLD' : null;
  }

  *bindsIn(text: string): Generator<CorrelationBind> {
    for (const bind of text.matchAll(COLUMN_BIND)) yield { offset: bind.index!, correlation: bind[1].toUpperCase(), column: bind[2].toUpperCase() };
  }

  inStandardNames(text: string): string {
    return this.replaced(text, (image, column) => `:${image}.${column}`);
  }

  withPlaceholders(text: string): string {
    return this.replaced(text, placeholderOf);
  }

  inCondition(condition: string, valueOf: (placeholder: string) => string): string {
    return condition.replace(new RegExp(`(?<![\\w.])(?::?)(${NAME})\\."?(${NAME})"?`, 'g'), (whole, correlation: string, column: string) => {
      const image = this.imageOf(correlation);
      return image === null ? whole : valueOf(placeholderOf(image, column));
    });
  }

  positionIn(text: string, rewrittenOffset: number): { line: number; position: number } {
    let growth = 0;
    for (const bind of text.matchAll(COLUMN_BIND)) {
      const image = this.imageOf(bind[1]);
      if (image === null) continue;
      const placeholder = placeholderOf(image, bind[2]);
      if (bind.index! + growth + placeholder.length > rewrittenOffset) break;
      growth += placeholder.length - bind[0].length;
    }
    return lineAndColumn(text, Math.max(0, rewrittenOffset - growth));
  }

  private replaced(text: string, replacement: (image: Image, column: string) => string): string {
    return text.replace(COLUMN_BIND, (whole, correlation: string, column: string) => {
      const image = this.imageOf(correlation);
      return image === null ? whole : replacement(image, column);
    });
  }
}

export function lineAndColumn(text: string, offset: number): { line: number; position: number } {
  const before = text.slice(0, offset);
  return { line: before.split('\n').length, position: offset - (before.lastIndexOf('\n') + 1) + 1 };
}

import type { INode } from '../VirtualFileSystem';
import { parseColorSpec, type ColorExtension } from './ColorSpec';
import { quoteLocale } from './CoreutilsKit';
import { isDircolorsTerminal } from './DircolorsCommand';

const LS_DEFAULT_INDICATORS: Readonly<Record<string, string>> = {
  lc: '\x1b[', rc: 'm', ec: '', rs: '0', no: '', fi: '', di: '01;34', ln: '01;36', pi: '33', so: '01;35',
  bd: '01;33', cd: '01;33', mi: '', or: '', ex: '01;32', do: '01;35', su: '37;41', sg: '30;43', st: '37;44',
  ow: '34;42', tw: '30;42', ca: '30;41', mh: '', cl: '\x1b[K',
};

export interface LsColorEnvironment {
  readonly lsColors: string;
  readonly term: string;
  readonly colorterm: string;
}

export interface ColorableName {
  readonly name: string;
  readonly inode: INode | null;
  readonly dangling: boolean;
}

export class LsPainter {
  private painted = false;
  readonly followsReferent: boolean;

  private constructor(private readonly indicators: ReadonlyMap<string, string>, private readonly extensions: readonly ColorExtension[]) {
    this.followsReferent = indicators.get('ln') === 'target';
  }

  static from(environment: LsColorEnvironment): { painter: LsPainter | null; diagnostics: string[] } {
    if (environment.lsColors === '') {
      const known = environment.colorterm !== '' || (environment.term !== '' && isDircolorsTerminal(environment.term));
      return { painter: known ? new LsPainter(new Map(Object.entries(LS_DEFAULT_INDICATORS)), []) : null, diagnostics: [] };
    }
    const spec = parseColorSpec(environment.lsColors, LS_DEFAULT_INDICATORS);
    if (spec.parsable) return { painter: new LsPainter(spec.indicators, spec.extensions), diagnostics: [] };
    const diagnostics = spec.unknownPrefix === null ? [] : [`ls: unrecognized prefix: ${quoteLocale(spec.unknownPrefix)}`];
    return { painter: null, diagnostics: [...diagnostics, 'ls: unparsable value for LS_COLORS environment variable'] };
  }

  resolvesLinks(long: boolean): boolean {
    return this.isColored('or') || (this.isColored('ex') && this.followsReferent) || (this.isColored('mi') && long);
  }

  paint(text: string, subject: ColorableName, startColumn: number, lineWidth: number): string {
    const sequence = this.sequenceOf(subject);
    const normal = this.isColored('no');
    if (sequence === '' && !normal) return text;
    this.painted = true;
    const opened = sequence === '' ? text : `${normal ? this.restore() : ''}${this.escape(sequence)}${text}`;
    const wraps = lineWidth > 0 && Math.floor(startColumn / lineWidth) !== Math.floor((startColumn + text.length - 1) / lineWidth);
    return `${opened}${this.reset()}${wraps ? this.value('cl') : ''}`;
  }

  startLine(): string {
    if (!this.isColored('no')) return '';
    this.painted = true;
    return this.escape(this.value('no'));
  }

  finish(output: string): string {
    if (!this.painted) return output;
    const first = output.indexOf(this.value('lc'));
    const restored = this.value('lc') === '\x1b[' && this.value('rc') === 'm' ? output : `${output}${this.restore()}`;
    return first < 0 ? restored : `${restored.slice(0, first)}${this.reset()}${restored.slice(first)}`;
  }

  private value(label: string): string {
    return this.indicators.get(label) ?? '';
  }

  private isColored(label: string): boolean {
    return !['', '0', '00'].includes(this.value(label));
  }

  private escape(sequence: string): string {
    return `${this.value('lc')}${sequence}${this.value('rc')}`;
  }

  private restore(): string {
    return `${this.value('lc')}${this.value('rc')}`;
  }

  private reset(): string {
    return this.value('ec') !== '' ? this.value('ec') : this.escape(this.value('rs'));
  }

  private sequenceOf({ name, inode, dangling }: ColorableName): string {
    if (inode === null) return this.value(this.isColored('mi') ? 'mi' : 'or');
    const label = this.labelOf(inode, dangling);
    if (label !== 'fi') return this.value(label);
    const folded = name.toLowerCase();
    const extension = this.extensions.find(({ suffix }) => folded.endsWith(suffix.toLowerCase()));
    return extension?.sequence ?? this.value('fi');
  }

  private labelOf(inode: INode, dangling: boolean): string {
    const mode = inode.permissions;
    const executable = (mode & 0o111) !== 0;
    switch (inode.type) {
      case 'directory':
        if ((mode & 0o1002) === 0o1002 && this.isColored('tw')) return 'tw';
        if ((mode & 0o002) !== 0 && this.isColored('ow')) return 'ow';
        return (mode & 0o1000) !== 0 && this.isColored('st') ? 'st' : 'di';
      case 'symlink': return dangling && (this.followsReferent || this.isColored('or')) ? 'or' : 'ln';
      case 'fifo': return 'pi';
      case 'socket': return 'so';
      case 'blockdev': return 'bd';
      case 'chardev': return 'cd';
      default:
        if ((mode & 0o4000) !== 0 && this.isColored('su')) return 'su';
        if ((mode & 0o2000) !== 0 && this.isColored('sg')) return 'sg';
        if (inode.fileCapabilities && this.isColored('ca')) return 'ca';
        if (executable && this.isColored('ex')) return 'ex';
        return inode.linkCount > 1 && this.isColored('mh') ? 'mh' : 'fi';
    }
  }
}

import type { CaptureFrame } from './CaptureFrame';
import { CaptureFileBuffer, type CaptureFileHeader } from './CaptureFileFormat';
import { formatLocalTime } from '../../system/SystemInfo';

const PCAP_FILE_HEADER_BYTES = 24;
const PCAP_RECORD_HEADER_BYTES = 16;
const MEGABYTE = 1_000_000;

export interface RotationPolicy {
  sizeLimitMegabytes: number | null;
  rotateSeconds: number | null;
  fileCount: number | null;
}

export type WriteOutcome = 'written' | 'limit-reached' | 'write-failed';

function suffixWidth(fileCount: number | null): number {
  if (fileCount === null) return 0;
  let remaining = fileCount - 1;
  let digits = 0;
  while (remaining > 0) {
    digits++;
    remaining = Math.floor(remaining / 10);
  }
  return digits;
}

export class CaptureFileWriter {
  private buffer: CaptureFileBuffer;
  private currentName: string;
  private sizeBytes = PCAP_FILE_HEADER_BYTES;
  private sizeCount = 0;
  private timeCount = 0;
  private openedAt: Date;
  private readonly width: number;

  constructor(
    private readonly template: string,
    private readonly policy: RotationPolicy,
    private readonly header: CaptureFileHeader,
    private readonly write: (path: string, content: string) => boolean,
    private readonly now: () => Date,
    private readonly zoneName: string,
  ) {
    this.buffer = new CaptureFileBuffer(header);
    this.width = suffixWidth(policy.fileCount);
    this.openedAt = now();
    this.currentName = this.nameFor(0, this.policy.sizeLimitMegabytes !== null ? this.width : 0);
  }

  get fileName(): string {
    return this.currentName;
  }

  open(): boolean {
    return this.flush();
  }

  add(frame: CaptureFrame): WriteOutcome {
    const rotation = this.rotateIfDue();
    if (rotation !== 'written') return rotation;
    this.buffer.append(frame);
    this.sizeBytes += PCAP_RECORD_HEADER_BYTES + Math.min(frame.length, this.header.snaplen);
    return this.flush() ? 'written' : 'write-failed';
  }

  private rotateIfDue(): WriteOutcome {
    const seconds = this.policy.rotateSeconds;
    if (seconds !== null && seconds > 0) {
      const at = this.now();
      if ((at.getTime() - this.openedAt.getTime()) / 1000 >= seconds) {
        this.openedAt = at;
        this.timeCount++;
        if (this.policy.sizeLimitMegabytes === null && this.policy.fileCount !== null
          && this.timeCount >= this.policy.fileCount) {
          return 'limit-reached';
        }
        this.sizeCount = 0;
        return this.startFile(this.nameFor(0, 0));
      }
    }
    const limit = this.policy.sizeLimitMegabytes;
    if (limit !== null && this.sizeBytes > limit * MEGABYTE) {
      this.sizeCount++;
      if (this.policy.fileCount !== null && this.sizeCount >= this.policy.fileCount) this.sizeCount = 0;
      return this.startFile(this.nameFor(this.sizeCount, this.width));
    }
    return 'written';
  }

  private startFile(name: string): WriteOutcome {
    this.currentName = name;
    this.buffer = new CaptureFileBuffer(this.header);
    this.sizeBytes = PCAP_FILE_HEADER_BYTES;
    return this.flush() ? 'written' : 'write-failed';
  }

  private nameFor(count: number, width: number): string {
    const base = this.policy.rotateSeconds !== null && this.policy.rotateSeconds > 0
      ? formatLocalTime(this.template, this.openedAt.getTime(), this.zoneName)
      : this.template;
    if (count === 0 && width === 0) return base;
    return `${base}${String(count).padStart(width, '0')}`;
  }

  private flush(): boolean {
    return this.write(this.currentName, this.buffer.content());
  }
}

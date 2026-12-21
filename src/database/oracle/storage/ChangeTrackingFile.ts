const TRACKING_FILE_INCREMENT_BYTES = 10 * 1024 * 1024;
const MINIMUM_TRACKING_BYTES_PER_DATAFILE = 320 * 1024;
const TRACKED_BYTES_PER_TRACKING_BYTE = 30_000;
const RETAINED_BITMAPS = 8;

export function changeTrackingFileBytes(datafileBytes: readonly number[]): number {
  const needed = datafileBytes.reduce((total, bytes) => total + Math.max(MINIMUM_TRACKING_BYTES_PER_DATAFILE, bytes / TRACKED_BYTES_PER_TRACKING_BYTE), 0);
  return Math.max(1, Math.ceil(needed / TRACKING_FILE_INCREMENT_BYTES)) * TRACKING_FILE_INCREMENT_BYTES;
}

export class ChangeTrackingFile {
  private bitmapStartScns: number[];

  constructor(readonly path: string, readonly sizeBytes: number, startScn: number) {
    this.bitmapStartScns = [startScn];
  }

  switchBitmap(scn: number): void {
    this.bitmapStartScns.push(scn);
    if (this.bitmapStartScns.length > RETAINED_BITMAPS) this.bitmapStartScns.shift();
  }

  covers(parentCheckpointScn: number): boolean {
    return parentCheckpointScn > 0 && this.bitmapStartScns[0] <= parentCheckpointScn;
  }

  restart(scn: number): void {
    this.bitmapStartScns = [scn];
  }
}

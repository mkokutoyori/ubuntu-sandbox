import type { FileType, INode } from '../VirtualFileSystem';

interface InodeTimes {
  readonly mtime: number;
  readonly atime: number;
  readonly ctime: number;
}

let latestTimes: InodeTimes = { mtime: 0, atime: 0, ctime: 0 };

function timesOf(mtime: number, atime: number, ctime: number): InodeTimes {
  if (latestTimes.mtime !== mtime || latestTimes.atime !== atime || latestTimes.ctime !== ctime) latestTimes = { mtime, atime, ctime };
  return latestTimes;
}

export interface NewInode {
  readonly id: number;
  readonly type: FileType;
  readonly permissions: number;
  readonly uid: number;
  readonly gid: number;
  readonly children: Map<string, number>;
  readonly linkCount: number;
  readonly now: number;
}

export class StoredInode implements INode {
  readonly id: number;
  type: FileType;
  permissions: number;
  uid: number;
  gid: number;
  content = '';
  target = '';
  children: Map<string, number>;
  linkCount: number;
  size = 0;
  revision = 0;
  generator: INode['generator'] = undefined;
  private times: InodeTimes;

  constructor(made: NewInode) {
    this.id = made.id;
    this.type = made.type;
    this.permissions = made.permissions;
    this.uid = made.uid;
    this.gid = made.gid;
    this.children = made.children;
    this.linkCount = made.linkCount;
    this.times = timesOf(made.now, made.now, made.now);
  }

  get mtime(): number {
    return this.times.mtime;
  }

  set mtime(mtime: number) {
    this.times = timesOf(mtime, this.times.atime, this.times.ctime);
  }

  get atime(): number {
    return this.times.atime;
  }

  set atime(atime: number) {
    this.times = timesOf(this.times.mtime, atime, this.times.ctime);
  }

  get ctime(): number {
    return this.times.ctime;
  }

  set ctime(ctime: number) {
    this.times = timesOf(this.times.mtime, this.times.atime, ctime);
  }
}

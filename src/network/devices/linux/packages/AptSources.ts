export const SOURCES_LIST_PATH = '/etc/apt/sources.list';
export const SOURCES_LIST_D = '/etc/apt/sources.list.d';

export const JAMMY_CLOUD_SOURCES_LIST = [
  '## Note, this file is written by cloud-init on first boot of an instance',
  '## modifications made here will not survive a re-bundle.',
  '## if you wish to make changes you can:',
  '## a.) add \'apt_preserve_sources_list: true\' to /etc/cloud/cloud.cfg',
  '##     or do the same in user-data',
  '## b.) add sources in /etc/apt/sources.list.d',
  '## c.) make changes to template file /etc/cloud/templates/sources.list.tmpl',
  '',
  '# See http://help.ubuntu.com/community/UpgradeNotes for how to upgrade to',
  '# newer versions of the distribution.',
  'deb http://archive.ubuntu.com/ubuntu jammy main restricted',
  '# deb-src http://archive.ubuntu.com/ubuntu jammy main restricted',
  '',
  '## Major bug fix updates produced after the final release of the',
  '## distribution.',
  'deb http://archive.ubuntu.com/ubuntu jammy-updates main restricted',
  '# deb-src http://archive.ubuntu.com/ubuntu jammy-updates main restricted',
  '',
  '## N.B. software from this repository is ENTIRELY UNSUPPORTED by the Ubuntu',
  '## team. Also, please note that software in universe WILL NOT receive any',
  '## review or updates from the Ubuntu security team.',
  'deb http://archive.ubuntu.com/ubuntu jammy universe',
  '# deb-src http://archive.ubuntu.com/ubuntu jammy universe',
  'deb http://archive.ubuntu.com/ubuntu jammy-updates universe',
  '# deb-src http://archive.ubuntu.com/ubuntu jammy-updates universe',
  '',
  '## N.B. software from this repository is ENTIRELY UNSUPPORTED by the Ubuntu',
  '## team, and may not be under a free licence. Please satisfy yourself as to',
  '## your rights to use the software. Also, please note that software in',
  '## multiverse WILL NOT receive any review or updates from the Ubuntu',
  '## security team.',
  'deb http://archive.ubuntu.com/ubuntu jammy multiverse',
  '# deb-src http://archive.ubuntu.com/ubuntu jammy multiverse',
  'deb http://archive.ubuntu.com/ubuntu jammy-updates multiverse',
  '# deb-src http://archive.ubuntu.com/ubuntu jammy-updates multiverse',
  '',
  '## N.B. software from this repository may not have been tested as',
  '## extensively as that contained in the main release, although it includes',
  '## newer versions of some applications which may provide useful features.',
  '## Also, please note that software in backports WILL NOT receive any review',
  '## or updates from the Ubuntu security team.',
  'deb http://archive.ubuntu.com/ubuntu jammy-backports main restricted universe multiverse',
  '# deb-src http://archive.ubuntu.com/ubuntu jammy-backports main restricted universe multiverse',
  '',
  'deb http://security.ubuntu.com/ubuntu jammy-security main restricted',
  '# deb-src http://security.ubuntu.com/ubuntu jammy-security main restricted',
  'deb http://security.ubuntu.com/ubuntu jammy-security universe',
  '# deb-src http://security.ubuntu.com/ubuntu jammy-security universe',
  'deb http://security.ubuntu.com/ubuntu jammy-security multiverse',
  '# deb-src http://security.ubuntu.com/ubuntu jammy-security multiverse',
  '',
].join('\n');

export interface AptSource {
  readonly uri: string;
  readonly suite: string;
  readonly components: readonly string[];
}

export function parseSourcesList(text: string): AptSource[] {
  const sources: AptSource[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    const fields = line.split(/\s+/).filter((field) => !/^\[.*\]$/.test(field));
    if (fields[0] !== 'deb' || fields.length < 4) continue;
    sources.push({ uri: fields[1].replace(/\/+$/, ''), suite: fields[2], components: fields.slice(3) });
  }
  return sources;
}

export interface SourcesReader {
  readFile(path: string): string | null;
  exists(path: string): boolean;
  listDirectory(path: string): ReadonlyArray<{ readonly name: string }> | null;
}

export function enabledSources(vfs: SourcesReader): AptSource[] {
  const texts = [vfs.readFile(SOURCES_LIST_PATH) ?? ''];
  if (vfs.exists(SOURCES_LIST_D)) {
    const names = (vfs.listDirectory(SOURCES_LIST_D) ?? []).map((entry) => entry.name).filter((name) => name.endsWith('.list')).sort();
    for (const name of names) texts.push(vfs.readFile(`${SOURCES_LIST_D}/${name}`) ?? '');
  }
  return texts.flatMap(parseSourcesList);
}

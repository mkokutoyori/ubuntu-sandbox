"""Records what a real ubuntu:24.04 answers when a path does not open.

usage: record_linux_paths.py user|tools|root CORPUS.txt CAPTURE.json

user and tools run as uid 1000, root in a private mount namespace. The setup is
the one probe-why-a-path-does-not-open.test.ts types before each command.
"""
import json
import os
import shutil
import subprocess
import sys

LAB = '/tmp/pathlab'
SETUP = (
    "umask 022; mkdir d e; printf 'alpha\\nbeta\\ngamma\\n' > a.txt; echo hi > b.txt; touch -r a.txt b.txt; : > empty; "
    "ln -s /tmp/pathlab/a.txt link; ln -s loop loop; ln -s nowhere dangling; ln -s target dang; "
    "ln -s nodir/x dangdir; mkdir d/s; ln -s d/s dlink; echo in-d > d/a.txt"
)
IMAGES = {
    'user': 'ubuntu:24.04 (coreutils 9.4, bash 5.2.21, findutils 4.9.0), LANG=C.UTF-8, uid 1000',
    'tools': 'ubuntu:24.04 and its packages, LANG=C.UTF-8, uid 1000',
    'root': 'ubuntu:24.04 (util-linux 2.39.3, systemd 255.4), uid 0, private mount namespace',
}


def environment(role):
    account = {'HOME': '/root', 'USER': 'root'} if role == 'root' else {'HOME': '/home/ubuntu', 'USER': 'ubuntu'}
    return {
        'PATH': '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
        'LANG': 'C.UTF-8', 'TERM': 'dumb', 'SHELL': '/bin/bash', **account,
    }


def answer(role, command):
    os.mkdir(LAB)
    if role == 'root':
        subprocess.run(['mount', '-t', 'tmpfs', 'none', LAB], check=True)
    else:
        os.chown(LAB, 1000, 1000)
    identity = [] if role == 'root' else ['setpriv', '--reuid', '1000', '--regid', '1000', '--clear-groups']
    script = f'{SETUP}\n{{ {command} ; }} 2>&1; echo rc=$?'
    try:
        ran = subprocess.run(
            identity + ['timeout', '-k1', '3', 'bash', '-c', script], env=environment(role), cwd=LAB,
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
        return ran.stdout.decode('utf8', 'replace').replace('\r', '').rstrip('\n')
    finally:
        if role == 'root':
            subprocess.run(['umount', '-l', LAB], check=True)
        shutil.rmtree(LAB)


def main(role, corpus, capture):
    if os.path.lexists(LAB):
        sys.exit(f'{LAB} exists: not touched')
    if role == 'root' and 'PATHS_NAMESPACE' not in os.environ:
        os.environ['PATHS_NAMESPACE'] = '1'
        os.execvp('unshare', ['unshare', '-m', sys.executable, *sys.argv])
    with open(corpus) as lines:
        commands = lines.read().rstrip('\n').split('\n')
    entries = [{'index': index, 'command': command, 'output': answer(role, command)} for index, command in enumerate(commands)]
    with open(capture, 'w') as out:
        json.dump({'image': IMAGES[role], 'entries': entries}, out, indent=1, ensure_ascii=False)
        out.write('\n')


if __name__ == '__main__':
    main(*sys.argv[1:4])

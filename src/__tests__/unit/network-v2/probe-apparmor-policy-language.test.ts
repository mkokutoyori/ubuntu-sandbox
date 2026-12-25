/**
 * The policy language of AppArmor 3.0.4 (parser/parser_lex.l, parser_yacc.y, parser_misc.c, parser_regex.c, tag v3.0.4):
 * the lexer states, the rules, the globs and the texts of the syntax errors. Everything here is new, so every case falls
 * on the parent; the witness is the first one, a profile that uses each kind of rule and is accepted.
 */
import { describe, it, expect } from 'vitest';
import { PolicyParser } from '@/network/devices/linux/apparmor/PolicyParser';
import { PolicySyntaxError } from '@/network/devices/linux/apparmor/PolicyLexer';
import { compilePolicy } from '@/network/devices/linux/apparmor/SecurityProfile';
import { PathMatcher } from '@/network/devices/linux/apparmor/PathPattern';

const FILES: Record<string, string> = {
  'tunables/global': '@{PROC}=/proc/\n@{HOME}=@{HOMEDIRS}/*/ /root/\n@{HOMEDIRS}=/home/\n',
  'abstractions/base': '  /dev/null rw,\n  /usr/share/zoneinfo/** r,\n',
};

const parse = (text: string) => new PolicyParser({
  text, path: '/etc/apparmor.d/x', forceComplain: false,
  source: {
    open: (name) => (name in FILES ? [{ path: `/etc/apparmor.d/${name}`, content: FILES[name] }] : null),
    describe: (name) => name,
  },
}).parse();

const refusal = (text: string): string => {
  try {
    parse(text);
  } catch (error) {
    if (error instanceof PolicySyntaxError) return `${error.line}: ${error.reason}`;
    throw error;
  }
  return 'accepted';
};

const FULL = `# a comment
#include <tunables/global>
@{DATA} = /srv/data /srv/other
/usr/bin/tool flags=(complain) {
  #include <abstractions/base>
  include if exists <local/tool>
  capability net_bind_service dac_override,
  audit deny capability sys_admin,
  network inet stream,
  network inet6 udp,
  signal (send, receive) set=(term, hup) peer=/usr/bin/tool,
  ptrace read peer=unconfined,
  unix (connect, send) type=stream peer=(addr=@/tmp/x),
  dbus send bus=system path=/org/x interface=org.x member=Get,
  mount fstype=ext4 options=(rw, nosuid) /dev/sdb1 -> /mnt/,
  umount /mnt/,
  set rlimit nofile <= 1024,
  change_profile -> /usr/bin/other,
  @{DATA}/{a,b}/** rw,
  owner @{HOME}/.tool r,
  /usr/bin/helper Cx -> helper,
  /bin/cat ix,
  deny /etc/shadow r,
  "/srv/with space" r,
  profile helper {
    /etc/passwd r,
  }
  ^hat {
    /etc/group r,
  }
}
`;

describe('the policy language of AppArmor 3.0.4', () => {
  it('witness: a profile with every kind of rule is accepted', () => {
    const { profiles } = parse(FULL);
    expect(profiles).toHaveLength(1);
    const [tool] = profiles;
    expect([tool.name, tool.mode, tool.files.length, tool.capabilities.length, tool.network.length, tool.mediations.length, tool.children.map((child) => [child.name, child.hat])])
      .toEqual(['/usr/bin/tool', 'complain', 8, 2, 2, 7, [['helper', false], ['hat', true]]]);
    expect(tool.limits).toEqual([{ resource: 'nofile', value: 1024 }]);
  });

  it('a rule grants what it says, a deny rule wins and stays quiet', () => {
    const [tool] = compilePolicy(parse(FULL));
    expect([...tool.file('/srv/other/b/x/y', true).allowed].sort()).toEqual(['a', 'c', 'd', 'r', 'w']);
    expect(tool.file('/srv/other/c/x', true).allowed.size).toBe(0);
    expect(tool.file('/home/ana/.tool', true).allowed.has('r')).toBe(true);
    expect(tool.file('/home/ana/.tool', false).allowed.has('r')).toBe(false);
    expect([tool.file('/etc/shadow', true).allowed.size, tool.file('/etc/shadow', true).quiet.has('r')]).toEqual([0, true]);
    expect(tool.file('/srv/with space', true).allowed.has('r')).toBe(true);
    expect(tool.file('/usr/bin/helper', true).exec).toEqual({ steps: ['child'], unsafe: false, target: 'helper' });
    expect([tool.capability('net_bind_service').allowed, tool.capability('sys_admin')]).toEqual([true, { allowed: false, quiet: false, audited: false }]);
    expect([tool.socket('inet', 'stream').allowed, tool.socket('inet', 'dgram').allowed, tool.socket('inet6', 'dgram').allowed]).toEqual([true, false, true]);
    expect([tool.signal('send', 15, '/usr/bin/tool').allowed, tool.signal('send', 9, '/usr/bin/tool').allowed]).toEqual([true, false]);
  });

  it('a star stays in one directory and never matches an empty name', () => {
    const table: Array<[string, string, boolean]> = [
      ['/etc/*', '/etc/passwd', true], ['/etc/*', '/etc/', false], ['/etc/*', '/etc/ssl/x', false], ['/etc/**', '/etc/ssl/x', true], ['/etc/**', '/etc/', false],
      ['/etc/*bar', '/etc/bar', true], ['/x/{a,b*}', '/x/bcd', true], ['/x/[a-c]?', '/x/b1', true], ['/x/a.b', '/x/aXb', false], ['/{usr/,}bin/cat', '/bin/cat', true],
      ['/x/\\*', '/x/*', true], ['/x/\\*', '/x/a', false],
    ];
    expect(table.map(([pattern, path]) => [pattern, path, new PathMatcher([pattern]).matches(path)])).toEqual(table);
  });

  it('a mistake is named with its line and the token that surprised the parser', () => {
    const inside = (rule: string): string => refusal(`/usr/bin/x {\n${rule}\n}\n`);
    expect(inside('/etc/passwd r')).toBe('3: syntax error, unexpected TOK_CLOSE');
    expect(inside('/etc/passwd,')).toBe('2: syntax error, unexpected TOK_END_OF_RULE, expecting TOK_MODE');
    expect(inside('/bin/cat x,')).toBe("2: Invalid mode, 'x' must be preceded by exec qualifier 'i', 'p', 'c', or 'u'");
    expect(inside('/etc/a r\n/etc/b r,')).toBe('3: missing an end of line character? (entry: /etc/a)');
    expect(inside('/etc/a wa,')).toBe("2: Conflict 'a' and 'w' perms are mutually exclusive.");
    expect(inside('capability flying,')).toBe('2: Invalid capability flying.');
    expect(inside('#include <abstractions/none>')).toBe("2: Could not open 'abstractions/none'");
    expect(refusal('tool {\n}\n')).toBe("2: Profile names must begin with a '/', namespace or keyword 'profile' or 'hat'.");
    expect(refusal('profile tool /usr/bin/tool {\n  /etc/passwd r,\n')).toBe('3: syntax error, unexpected end of file');
    expect(refusal('@{X}=/a\n@{X}=/b\n')).toBe('3: variable @{X} was previously declared');
  });

  it('an unknown variable and two exec rules that disagree are refused when the policy is compiled', () => {
    expect(() => compilePolicy(parse('/usr/bin/x {\n  @{NOWHERE}/a r,\n}\n'))).toThrow('Found reference to variable NOWHERE, but is never declared');
    expect(() => compilePolicy(parse('/usr/bin/x {\n  /bin/a ix,\n  /bin/a px,\n}\n'))).toThrow('/usr/bin/x');
  });
});

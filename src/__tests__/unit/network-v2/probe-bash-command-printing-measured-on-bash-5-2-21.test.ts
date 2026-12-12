/*
 * How bash prints a command back, ported from print_cmd.c of bash 5.2.21 (the Ubuntu noble orig tarball, sha256
 * ec21ab4e…): declare -f and type print a function through named_function_string (inside_function_def set, so a
 * list is one command per line ending in ";", a group nests on several lines, elif is printed as a nested else/if,
 * |& as 2>&1 |, a here-document body after its header, a numeric redirector printed when it is not the default),
 * a function nested in the body is printed by print_function_def ("function g () " outside posix mode), and
 * --pretty-print reads the input one command at a time and prints each through make_command_string with
 * posixly_correct set (eval.c pretty_print_loop: one newline for a run of empty reads, ignored with -c, refused in
 * an interactive shell). Measured on the real bash 5.2.21 of the dev container (scratchpad gen50, gen45/real.py, run
 * from /tmp/ff with 2>&1 and the status in brackets; the 'line 1: ' prefix is dropped on both sides). The same
 * printer labels a background group in `jobs` (jobs.c keeps make_command_string's text), a $( ) is re-printed as
 * parse_comsub does since 5.2 (print_comsub of the parsed body, inside double quotes too), and the end of a $( ),
 * "$( )" or <( ) is found past the ")" of a case pattern. Three parser gaps met on the way are measured here too:
 * a word after a redirection (`echo > o a b`, simple_command_element in parse.y), a numbered here-string or
 * here-document (`3<<< w`, `4<<E`), and |& with redirections after [[ ]], (( )) and for (( )).
 *
 * Measured against the commit before (git stash on src): 37 of 60 cases fall. The 23 that pass either way are
 * non-regression witnesses of what the former printer already rendered: declare -f of a list, an and-or list and a
 * negated pipeline, if (also nested), for, for (( )), while/until, a group and a subshell, the plain redirections,
 * single/double/$'' quoting, a function with redirections, function f, time and time -p, comments dropped,
 * select, a $( ) spanning two lines, a pipe at the end of a line, declare -f of every function, while and if with
 * a redirection, declare -f under set -o posix, declare -F, and --pretty-print ignored with -c.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

type Sh = { executeCommand(line: string): Promise<string> };

const normalise = (text: string): string => text.replace(/line 1: /g, '').replace(/[\u2018\u2019]/g, "'").replace(/\n+$/, '');

async function lab(): Promise<Sh> {
  const machine = new LinuxPC('linux-pc', 'PC1', 0, 0) as unknown as Sh & { powerOn(): void };
  machine.powerOn();
  await machine.executeCommand('rm -rf /tmp/ff; mkdir -p /tmp/ff; cd /tmp/ff');
  return machine;
}

const CASES: ReadonlyArray<readonly [string, string]> = [
  ["printf '%s\\n' 'f() { a; b; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    a;\n    b\n}\n[0]"],
  ["printf '%s\\n' 'f() { echo hi; }' 'type f' > s.sh; bash s.sh", "f is a function\nf () \n{ \n    echo hi\n}\n[0]"],
  ["printf '%s\\n' 'f() { a && b || c; ! d | e; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    a && b || c;\n    ! d | e\n}\n[0]"],
  ["printf '%s\\n' 'f() { a & b; c & }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    a & b;\n    c &\n}\n[0]"],
  ["printf '%s\\n' 'f() { a |& b; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    a 2>&1 | b\n}\n[0]"],
  ["printf '%s\\n' 'f() { if a; then b; elif c; then d; else e; fi; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    if a; then\n        b;\n    else\n        if c; then\n            d;\n        else\n            e;\n        fi;\n    fi\n}\n[0]"],
  ["printf '%s\\n' 'f() { if a; then b; fi; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    if a; then\n        b;\n    fi\n}\n[0]"],
  ["printf '%s\\n' 'f() { if a; then if b; then c; fi; fi; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    if a; then\n        if b; then\n            c;\n        fi;\n    fi\n}\n[0]"],
  ["printf '%s\\n' 'f() { for i in 1 2; do echo $i; done; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    for i in 1 2;\n    do\n        echo $i;\n    done\n}\n[0]"],
  ["printf '%s\\n' 'f() { for i; do :; done; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    for i in \"$@\";\n    do\n        :;\n    done\n}\n[0]"],
  ["printf '%s\\n' 'f() { for ((i=0;i<3;i++)); do :; done; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    for ((i=0; i<3; i++))\n    do\n        :;\n    done\n}\n[0]"],
  ["printf '%s\\n' 'f() { while a; do b; c; done; until d; do e; done; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    while a; do\n        b;\n        c;\n    done;\n    until d; do\n        e;\n    done\n}\n[0]"],
  ["printf '%s\\n' 'f() { case $1 in a|b) x;; c) ;; d) y; z;& e) w;;& esac; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    case $1 in \n        a | b)\n            x\n        ;;\n        c)\n\n        ;;\n        d)\n            y;\n            z\n        ;&\n        e)\n            w\n        ;;&\n    esac\n}\n[0]"],
  ["printf '%s\\n' 'f() { { a; b; }; ( c; d ); }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    { \n        a;\n        b\n    };\n    ( c;\n    d )\n}\n[0]"],
  ["printf '%s\\n' 'f() { [[ -n $x && $y == z* || ! -f $p ]]; (( x += 1 )); }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    [[ -n $x && $y == z* || ! -f $p ]];\n    (( x += 1 ))\n}\n[0]"],
  ["printf '%s\\n' 'f() { echo a > o 2>&1; cat < i >> o; exec 3>&- 4<&0; echo e >&2; ls &> o; ls &>> o; echo x >| o; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    echo a > o 2>&1;\n    cat < i >> o;\n    exec 3>&- 4<&0;\n    echo e 1>&2;\n    ls &> o;\n    ls &>> o;\n    echo x >| o\n}\n[0]"],
  ["printf '%s\\n' 'f() {' 'cat <<EOF' 'hello $x' 'EOF' '}' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    cat <<EOF\nhello $x\nEOF\n\n}\n[0]"],
  ["printf '%s\\n' 'f() {' 'cat <<-'\\''EOF'\\'' | wc -l' '\tbody' '\tEOF' 'echo after' '}' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    cat <<-'EOF' |\nbody\nEOF\n  wc -l\n    echo after\n}\n[0]"],
  ["printf '%s\\n' 'f() { local x=1 y; declare -a a=(1 2); z=$(date) w=`pwd` v=$((1+2)); a+=(3); a[1]=2; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    local x=1 y;\n    declare -a a=(1 2);\n    z=$(date) w=`pwd` v=$((1+2));\n    a+=(3);\n    a[1]=2\n}\n[0]"],
  ["printf '%s\\n' 'f() { echo '\\''a b'\\'' \"c $d\" $'\\''e\\n'\\'' \"${x:-y}\" \\$z \"a\\\"b\"; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    echo 'a b' \"c $d\" 'e\n' \"${x:-y}\" \\$z \"a\\\"b\"\n}\n[0]"],
  ["printf '%s\\n' 'f() { echo x; } > /dev/null' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    echo x\n} > /dev/null\n[0]"],
  ["printf '%s\\n' 'f() ( echo x; echo y )' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    ( echo x;\n    echo y )\n}\n[0]"],
  ["printf '%s\\n' 'f() { g() { :; }; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    function g () \n    { \n        :\n    }\n}\n[0]"],
  ["printf '%s\\n' 'function f { :; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    :\n}\n[0]"],
  ["printf '%s\\n' 'f() { time a | b; time -p c; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    time a | b;\n    time -p c\n}\n[0]"],
  ["printf '%s\\n' 'f() {' '  # c' '  a' '' '  b # d' '}' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    a;\n    b\n}\n[0]"],
  ["printf '%s\\n' 'f() { select x in a b; do break; done; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    select x in a b;\n    do\n        break;\n    done\n}\n[0]"],
  ["printf '%s\\n' 'f() { x=$(a' 'b); }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    x=$(a\nb)\n}\n[0]"],
  ["printf '%s\\n' 'f() { a |' ' b; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    a | b\n}\n[0]"],
  ["printf '%s\\n' 'f() { :; }' 'g() { echo g; }' 'declare -f' > s.sh; bash s.sh", "f () \n{ \n    :\n}\ng () \n{ \n    echo g\n}\n[0]"],
  ["printf '%s\\n' 'f() { echo \"$(cmd)\" ${#a[@]} ${a[*]} ${x/y/z}; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    echo \"$(cmd)\" ${#a[@]} ${a[*]} ${x/y/z}\n}\n[0]"],
  ["printf '%s\\n' 'f() { while :; do break; done > o; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    while :; do\n        break;\n    done > o\n}\n[0]"],
  ["printf '%s\\n' 'f() { if a; then :; fi 2> /dev/null; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    if a; then\n        :;\n    fi 2> /dev/null\n}\n[0]"],
  ["printf '%s\\n' 'f() { cat <<E; echo next' 'x' 'E' '}' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    cat <<E\nx\nE\n\n    echo next\n}\n[0]"],
  ["printf '%s\\n' 'f() { a; } 2>&1' 'type f' > s.sh; bash s.sh", "f is a function\nf () \n{ \n    a\n} 2>&1\n[0]"],
  ["printf '%s\\n' 'a; b' 'if x; then y; elif z; then w; fi' '' '# c' '' 'f() { a; b; }' 'for i in 1 2; do echo $i; done' 'cat <<E' 'body' 'E' 'echo tail' > s.sh; bash --pretty-print s.sh", "a; b\nif x; then\n    y;\nelse\n    if z; then\n        w;\n    fi;\nfi\n\nf () \n{ \n    a;\n    b\n}\nfor i in 1 2;\ndo\n    echo $i;\ndone\ncat <<E\nbody\nE\n\necho tail\n\n[0]"],
  ["printf '%s\\n' '{ a; b; }' '( c; d )' 'x && y || z &' 'case $1 in a) b;; esac' 'while a; do b; done' 'a |& b' > s.sh; bash --pretty-print s.sh", "{ a; b; }\n( c; d )\nx && y || z &\ncase $1 in \n    a)\n        b\n    ;;\nesac\nwhile a; do\n    b;\ndone\na 2>&1 | b\n\n[0]"],
  ["bash --pretty-print -c 'echo ran; a;b'", "ran\nbash: a: command not found\nbash: b: command not found\n[127]"],
  ["printf 'a;b\\n\\n\\nc\\n' | bash --pretty-print", "a; b\n\nc\n\n[0]"],
  ["printf 'echo ok\\n' | bash --pretty-print -i 2>&1 | grep -e warning -e '^ok'", "bash: warning: pretty-printing mode ignored in interactive shells\nok\n[0]"],
  ["printf '%s\\n' 'echo one' 'if' > s.sh; bash --pretty-print s.sh", "echo one\ns.sh: line 3: syntax error: unexpected end of file\n[1]"],
  ["printf '%s\\n' 'f() { g() { :; }; }' > s.sh; bash --pretty-print s.sh", "f () \n{ \n    g () \n    { \n        :\n    }\n}\n\n[0]"],
  ["printf '%s\\n' 'f() { echo hi; }' 'type -t f; type -f f; type -a f | head -3' > s.sh; bash s.sh", "function\ns.sh: line 2: type: f: not found\nf is a function\nf () \n{ \n[0]"],
  ["printf '%s\\n' 'f() { echo hi; }' 'set -o posix; declare -f f' > s.sh; bash s.sh", "f () \n{ \n    echo hi\n}\n[0]"],
  ["printf '%s\\n' 'f() { g() { :; }; }' 'set -o posix; declare -f f' > s.sh; bash s.sh", "f () \n{ \n    g () \n    { \n        :\n    }\n}\n[0]"],
  ["printf '%s\\n' 'f() { a; }' 'declare -F f; declare -F' > s.sh; bash s.sh", "f\ndeclare -f f\n[0]"],
  ["printf '%s\\n' 'f() { echo hi; }' 'command -V f' > s.sh; bash s.sh", "f is a function\nf () \n{ \n    echo hi\n}\n[0]"],
  ["bash -c 'ls /nope |& wc -l; { echo o; echo e >&2; } |& tr a-z A-Z; echo a 2>/dev/null |& cat'", "1\nO\nE\na\n[0]"],
  ["printf '%s\\n' 'f() { a > o |& b; if x; then y; fi |& z; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    a > o 2>&1 | b;\n    if x; then\n        y;\n    fi 2>&1 | z\n}\n[0]"],
  ["bash -c '[[ 1 ]] > o; echo s=$?; (( 1 )) 2> e; for ((i=0;i<1;i++)); do echo x; done > o2; cat o2; ls -1; (( 1/0 )) |& wc -l'", "s=0\nx\ne\no\no2\n1\n[0]"],
  ["bash -c 'for ((i=$(echo 1); i<$(echo 3); i++)); do echo $i; done; (( $(echo 1) )) && echo yes; (( $(echo 0) )) || echo no; x=3; (( x > $(echo 2) )) && echo gt; (( x++, $(echo 0) )); echo $x'", "1\n2\nyes\nno\ngt\n4\n[0]"],
  ["printf '%s\\n' 'f() { [[ a < b ]] > o3; (( x++ )) 2>/dev/null; [[ ( a || b ) && ! ( c ) ]]; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    [[ a < b ]] > o3;\n    (( x++ )) 2> /dev/null;\n    [[ ( -n a || -n b ) && ! ( -n c ) ]]\n}\n[0]"],
  ["printf '%s\\n' 'ls() { :; }' 'type -a ls | head -5; type -f ls; type -t -f ls' > s.sh; bash s.sh", "ls is a function\nls () \n{ \n    :\n}\nls is /usr/bin/ls\nfile\n[0]"],
  ["printf '%s\\n' '{ a' 'b; }' 'if x' 'then y' 'z' 'fi' 'exec <&- >&- 3<&0 <&3 >&o 1> o 0< i 3<<< w <<< w 2>> e' 'echo $( a' 'b ) \"$( c; d )\"' 'a &' 'b & c' '! a | b && c' 'time a | b' > s.sh; bash --pretty-print s.sh", "{ a; b; }\nif x; then\n    y; z;\nfi\nexec 0>&- 1>&- 3<&0 0<&3 >&o > o < i 3<<< w <<< w 2>> e\necho $(a\nb) \"$(c; d)\"\na &\nb & c\n! a | b && c\ntime a | b\n\n[0]"],
  ["printf '%s\\n' 'f() { x=$( a ;b ) y=\"$(  c|d  )\" z=`e ;f` w=$((  1+2 )) v=${u:-  q}; cat <( g ;h ) $'\\''a\\'\\''b'\\'' $\"tr\" \"a\\$b\" a\\ b; echo $(if a; then b; fi) $(case x in y) z;; esac); }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    x=$(a; b) y=\"$(c | d)\" z=`e ;f` w=$((  1+2 )) v=${u:-  q};\n    cat <(g; h) 'a'\\''b' \"tr\" \"a\\$b\" a\\ b;\n    echo $(if a; then\n    b;\nfi) $(case x in \n    y)\n        z\n    ;;\nesac)\n}\n[0]"],
  ["bash -c 'echo $(case x in x) echo hit;; esac) \"$(case y in (a|y) echo q;; esac)\"; cat <(case a in a) echo \"(\";; esac); echo $(case z in esac)end; x=$(case 1 in 1) (echo sub) ;; esac); echo $x'", "hit q\n(\nend\nsub\n[0]"],
  ["bash -c '{ sleep 1; echo a; } > /dev/null & ( sleep 1; echo b ) > /dev/null & for i in 1; do sleep 1; done & while sleep 1; do break; done 2>/dev/null & jobs'", "[1]   Running                 { sleep 1; echo a; } > /dev/null &\n[2]   Running                 ( sleep 1; echo b ) > /dev/null &\n[3]-  Running                 for i in 1;\ndo\n    sleep 1;\ndone &\n[4]+  Running                 while sleep 1; do\n    break;\ndone 2> /dev/null &\n[0]"],
  ["bash -c 'echo > o a b; cat o; printf \"x\\n\" > i; cat < i -n; cat 3<<< w <&3; echo 2>/dev/null c d'", "a b\n     1\tx\nw\nc d\n[0]"],
  ["printf '%s\\n' 'cat 4<<E <&4' 'in' 'E' 'echo >o2 x y; cat o2' > s.sh; bash s.sh", "in\nx y\n[0]"],
  ["printf '%s\\n' 'f() { cat 3<<< w <&3 > o a; echo > o b c; }' 'declare -f f' > s.sh; bash s.sh", "f () \n{ \n    cat a 3<<< w 0<&3 > o;\n    echo b c > o\n}\n[0]"],
];

describe('bash command printing against the real bash 5.2.21', () => {
  it.each(CASES)('%s', async (line, expected) => {
    const machine = await lab();
    const answer = await machine.executeCommand(`cd /tmp/ff; ${line} 2>&1; echo "[$?]"`);
    expect(normalise(answer)).toBe(expected);
  });
});

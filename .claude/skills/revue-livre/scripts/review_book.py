#!/usr/bin/env python3
import argparse
import re
import signal
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
DIRECTIVE = re.compile(r"\{\{(?:drill|questions)[a-z-]*:([^}|]+)\}\}")
NOISE = re.compile(r"\{\{(?!=).*?\}\}|```.*?```|<[^>]+>", re.S)
STEM = 6


def read(path):
    return path.read_text(encoding="utf8").replace("’", "'")


class Book:
    def __init__(self, folder):
        given = Path(folder)
        self.path = given if given.is_dir() else ROOT / "tutoriels" / folder
        self.sources = self.path / "sources"
        if not self.sources.is_dir():
            sys.exit(f"pas de dossier sources/ dans {self.path}")
        self.chapters = {f.stem: read(f) for f in sorted(self.sources.glob("*.md"))}
        self.order = {name: rank for rank, name in enumerate(self.chapters)}
        self.banks = {f.stem: read(f) for f in sorted((self.sources / "questions").glob("*.txt"))}
        self.home = {}
        for name, text in self.chapters.items():
            for bank in DIRECTIVE.findall(text):
                self.home.setdefault(bank, name)

    def pick(self, wanted, among):
        if not wanted:
            return list(among)
        found = [n for n in among if any(n == w or n.startswith(w) for w in wanted)]
        if not found:
            sys.exit(f"rien ne correspond à {' '.join(wanted)}")
        return found

    def annexes(self):
        return {name for name in self.chapters if "annexe" in name}


def show_map(book, _):
    for name, text in book.chapters.items():
        banks = [b for b, home in book.home.items() if home == name]
        print(f"{len(text.split()):>6} mots  {name}{'  <- ' + ', '.join(banks) if banks else ''}")
    orphans = [b for b in book.banks if b not in book.home]
    print(f"{len(book.chapters)} chapitres, {len(book.banks)} banques" + (f", sans chapitre : {orphans}" if orphans else ""))


def dense_reasons(paragraph):
    terms = len(re.findall(r"\*\*[^*]+\*\*", paragraph))
    english = len(re.findall(r"\(\*[^*]+\*", paragraph))
    numbers = len(re.findall(r"(?<![\w~^])\d", paragraph))
    if paragraph.lstrip().startswith(("|", "#", "$$", ":::")):
        return None
    if terms >= 3 and numbers == 0:
        return f"{terms} termes en gras, aucun chiffre"
    if english >= 3 and numbers < 3:
        return f"{english} termes anglais d'affilée"
    return None


def dense(book, args):
    for name in book.pick(args.names, book.chapters):
        heading = ""
        for part in re.split(r"\n\s*\n", re.split(r"\n::: summary", book.chapters[name])[0]):
            title = re.match(r"#{2,4} (.+)", part)
            if title:
                heading = title[1]
            reason = dense_reasons(part)
            if reason:
                print(f"{name} > {heading} : {reason}\n    {part.strip()[:args.width]}")


def questions(book, args):
    for bank in book.pick(args.names, book.banks):
        print(f"\n=== {bank} (posée dans {book.home.get(bank, '?')})")
        for line in book.banks[bank].splitlines():
            if line.strip():
                print(line if args.full or not re.match(r"[+-] ", line) else line.split(" | ")[0])


def bare(book, args):
    for bank in book.pick(args.names, book.banks):
        for number, line in enumerate(book.banks[bank].splitlines(), 1):
            option = re.match(r"[+-] .+? \| (.+)$", line)
            if option and len(re.findall(r"[a-zà-ÿ]{3,}", re.sub(r"\{\{.*?\}\}", "", option[1].lower()))) < 3:
                print(f"{bank}.txt:{number}: {line}")


def words(text):
    return set(re.findall(r"[a-zà-ÿœ]{5,}", NOISE.sub(" ", text).lower()))


def unseen(book, args):
    first, vocabulary = {}, set()
    for name, text in book.chapters.items():
        if name in book.annexes():
            continue
        for marked in re.findall(r"\*+([^*\n]+)\*+", text):
            vocabulary |= {word[:STEM] for word in words(marked)}
        for word in words(text):
            first.setdefault(word[:STEM], name)
    for bank in book.pick(args.names, book.banks):
        home = book.home.get(bank)
        if home is None:
            continue
        late = []
        for word in sorted(words(book.banks[bank])):
            seen = first.get(word[:STEM])
            if not args.all and word[:STEM] not in vocabulary:
                continue
            if seen is None or book.order[seen] > book.order[home]:
                late.append(f"{word}({seen.split('-')[0] if seen else 'jamais'})")
        if late:
            print(f"{bank} : {' '.join(late)}")


def check(book, args):
    for line in read(Path(args.file)).splitlines():
        if ":" not in line:
            continue
        bank, patterns = line.split(":", 1)
        home = book.home.get(bank.strip()) or book.pick([bank.strip()], book.chapters)[0]
        for pattern in filter(None, (p.strip() for p in patterns.split(";"))):
            hits = [n for n, t in book.chapters.items() if n not in book.annexes() and re.search(pattern, t, re.I)]
            if home in hits:
                verdict = "dans le chapitre"
            elif any(book.order[n] < book.order[home] for n in hits):
                verdict = "déjà vu"
            else:
                verdict = "TROP TÔT" if hits else "ABSENT"
            if args.all or verdict not in ("dans le chapitre", "déjà vu"):
                print(f"{verdict:<16} {bank.strip()} : {pattern}  {[n.split('-')[0] for n in hits][:6]}")
            if args.context and hits:
                place = home if home in hits else hits[0]
                found = re.search(pattern, book.chapters[place], re.I)
                print("      " + book.chapters[place][max(0, found.start() - 130):found.end() + 230].replace("\n", " "))


def apply(book, args):
    edits = []
    for block in re.split(r"^@@@ ", Path(args.file).read_text(encoding="utf8"), flags=re.M)[1:]:
        head, body = block.split("\n", 1)
        old, new = body.split("\n===>\n", 1)
        edits.append((head.strip(), old.strip("\n"), new.strip("\n")))
    texts, problems = {}, []
    for target, old, new in edits:
        files = sorted(book.sources.glob(target))
        if len(files) != 1:
            problems.append(f"{target} : {len(files)} fichiers")
            continue
        text = texts.get(files[0]) or files[0].read_text(encoding="utf8")
        if not old or text.count(old) != 1:
            problems.append(f"{target} : passage trouvé {text.count(old) if old else 0} fois : {old[:70]}")
            continue
        texts[files[0]] = text.replace(old, new)
    if problems:
        sys.exit("rien n'est écrit\n" + "\n".join(problems))
    for file, text in texts.items():
        file.write_text(text, encoding="utf8")
    print(f"{len(edits)} remplacements dans {len(texts)} fichiers")


def main():
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    parser = argparse.ArgumentParser(description="Lecture d'un livre de tutoriels/ pour sa revue. Seule la commande apply écrit.")
    parser.add_argument("book", help="nom du dossier sous tutoriels/, ou son chemin")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("map", help="chapitres, taille, banques de questions").set_defaults(run=show_map)
    for name, action, text in (
        ("dense", dense, "paragraphes qui alignent des termes sans exemple"),
        ("questions", questions, "énoncés et choix, sans les corrections"),
        ("bare", bare, "corrections réduites à un calcul ou à un mot"),
        ("unseen", unseen, "mots des questions encore jamais lus à ce stade du livre"),
    ):
        command = commands.add_parser(name, help=text)
        command.add_argument("names", nargs="*", help="débuts de noms ; tout par défaut")
        command.set_defaults(run=action)
        if name == "dense":
            command.add_argument("--width", type=int, default=220)
        if name == "unseen":
            command.add_argument("--all", action="store_true", help="aussi les mots jamais mis en gras ou en italique dans le livre")
        if name == "questions":
            command.add_argument("--full", action="store_true", help="avec les corrections")
    checking = commands.add_parser("check", help="notions d'une liste cherchées dans les chapitres")
    checking.add_argument("file", help="lignes « banque: motif;motif », motifs = expressions régulières")
    checking.add_argument("--all", action="store_true")
    checking.add_argument("--context", action="store_true")
    checking.set_defaults(run=check)
    applying = commands.add_parser("apply", help="remplacements exacts, tous ou aucun")
    applying.add_argument("file")
    applying.set_defaults(run=apply)
    args = parser.parse_args()
    args.run(Book(args.book), args)


if __name__ == "__main__":
    main()

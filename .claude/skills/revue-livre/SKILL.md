---
name: revue-livre
description: "Revue complète d'un livre de tutoriels/ (CFA, CAMS, FRM, CIA, PKI, Cisco, FortiGate, IPsec, RMAN, Oracle, Linux, Windows Server, Syslog…) : exactitude des faits et des calculs, clarté pour un lecteur qui ne connaît rien au domaine, et questions de fin de chapitre qui portent sur ce que le chapitre a vraiment enseigné. À utiliser dès que l'utilisateur demande une revue, une relecture, une vérification ou une amélioration d'un livre ou d'un chapitre, dit qu'un passage est difficile à comprendre, illisible ou mal introduit, demande de « continuer la lecture », de « faire la même vérification pour un autre livre » ou de contrôler les questions, exercices, TP ou examens blancs, même s'il ne nomme pas ce skill."
---

# Revue d'un livre de `tutoriels/`

Le lecteur visé est intelligent, mais il ne connaît rien au sujet. L'utilisateur est dans ce cas : informaticien, il lit des livres de finance ou de réseau pour apprendre. Un texte exact que ce lecteur ne comprend pas est donc un défaut, au même titre qu'une erreur.

La revue a trois volets. Fais ceux que la demande couvre ; « fais une revue du livre » les couvre tous, dans cet ordre, car les questions se comparent à des chapitres déjà corrigés.

| Volet | La question posée au texte | Guide |
|---|---|---|
| 1. Exactitude | Est-ce vrai, et le calcul tombe-t-il juste ? | ci-dessous |
| 2. Clarté | Un débutant comprend-il en une seule lecture ? | `references/clarte.md` |
| 3. Questions | A-t-on enseigné tout ce que la question emploie ? | `references/questions.md` |

Lis le guide d'un volet avant de le commencer.

## Avant de lire

1. Relis `CLAUDE.md` : il fixe la branche, les règles de test et celles des labs. Il prime sur ce skill.
2. `git fetch` puis fusionne si la branche a bougé : d'autres sessions poussent sur la même.
3. Repère le terrain :

```bash
python3 .claude/skills/revue-livre/scripts/review_book.py <livre> map
grep -rl "<livre>" src/__tests__ e2e scripts
```

La première commande donne les chapitres, leur taille et la place de chaque banque de questions. La seconde donne les tests qui lisent le livre ; ce sont eux qui régénèrent `rendu/` et qui prouvent que rien n'est cassé.

On modifie toujours `sources/`. Le dossier `rendu/` et le PDF sont produits à partir de là : une correction faite dans `rendu/` disparaît à la génération suivante.

## Lire vraiment

Lis les chapitres en entier et dans l'ordre, par lots, annexes comprises. Les scripts trouvent des mots, pas des idées : ils ne voient ni une explication fausse, ni un raisonnement qui saute une étape. Les derniers chapitres méritent la même attention que les premiers ; c'est là que la fatigue se voit dans un livre.

Note les défauts au fil de la lecture avec chapitre, passage et correction prévue, dans ton scratchpad. Si la conversation est résumée, cette liste est ce qui te permet de reprendre sans tout relire.

## Volet 1 : exactitude

- **Calculs.** Refais-les. Quand le livre sait calculer (`{{= expression ; décimales}}`), utilise cette forme plutôt qu'un résultat écrit à la main.
- **Cohérence.** Un même personnage, une même entreprise ou une même adresse IP garde ses chiffres et son rôle d'un chapitre à l'autre. Les renvois (« chapitre 38 ») mènent au bon endroit.
- **Impossibilités.** Une corrélation de 1,05, une perte supérieure à 100 %, un masque qui ne contient pas l'adresse : ces erreurs se voient sans documentation.
- **Faits datés.** Lois, seuils, versions, listes : vérifie à la source officielle. Si elle est inaccessible, dis-le ; n'écris pas de mémoire. N'envoie aucune information personnelle dans une requête et ne recopie pas un document réservé.
- **Commandes et sorties**, dans les livres techniques : elles viennent du simulateur. Si le livre et le simulateur diffèrent, cherche lequel a tort avant de corriger, et suis la règle des labs de `CLAUDE.md`.

## Corriger

Une correction courte se fait avec Edit. Pour un lot, écris un fichier de remplacements et applique-le d'un coup : le script refuse tout le lot si un passage est introuvable ou présent deux fois, ce qui évite un livre à moitié modifié.

```
@@@ 012-*.md
ancien passage exact
===>
nouveau passage
@@@ questions/ch12.txt
- ancien choix | ancienne correction
===>
- nouveau choix | nouvelle correction
```

```bash
python3 .claude/skills/revue-livre/scripts/review_book.py <livre> apply <fichier>
```

Un ajout dans le corps du chapitre peut en demander un dans le résumé final et le glossaire. Ne retire aucune notion du programme pour simplifier : on l'explique mieux.

## Vérifier et livrer

1. Régénère, puis relance **sans** `UPDATE_TUTORIAL` : le premier passage écrit le rendu, seul le second prouve qu'il est stable. Remplace les fichiers par ceux que le `grep` a trouvés ; pour un livre sans banque de questions, lis d'abord l'en-tête du test, qui dit comment il régénère.

```bash
UPDATE_TUTORIAL=1 npx vitest run <tests du livre>
npx vitest run <tests du livre>
```

2. Reconstruis le PDF et contrôle qu'il ne contient ni `{{` ni `NaN` :

```bash
TUTORIAL_PDF_CHROMIUM=/opt/pw-browsers/chromium npx tsx scripts/tutorial-pdf/build.ts tutoriels/<livre>
```

3. Commite en français : ce qui n'allait pas, les chapitres touchés, les tests lancés. Pousse à la fin de chaque partie finie et testée, sans attendre la fin du livre : la session peut s'arrêter à tout moment.
4. Envoie le PDF à l'utilisateur.

## Rendre compte

En français, sans jargon. Dis dans l'ordre : le constat général, comment tu as vérifié (et ce que tu n'as pas relu en entier), ce qui a changé avec les numéros de chapitre, puis ce que tu as laissé et pourquoi. Donne des comptes tirés du diff, pas de mémoire. Le nombre de pages n'est pas une limite : l'utilisateur préfère un livre plus long et plus clair.

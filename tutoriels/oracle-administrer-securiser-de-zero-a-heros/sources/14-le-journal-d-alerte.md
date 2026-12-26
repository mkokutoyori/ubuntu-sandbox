## Le journal d'alerte et le diagnostic

« Il s'est passé quelque chose cette nuit, mais je ne sais pas quoi. »

Cette phrase, vous l'entendrez souvent, et vous la prononcerez aussi. Heureusement, la base de données tient un journal intime. Elle y raconte tout : ses réveils, ses travaux, ses petites contrariétés et ses grosses colères. Ce chapitre vous apprend à le lire, à y chercher vite, et à ne plus jamais commencer une enquête par une supposition.

### Le cahier de nuit

À l'hôtel, le veilleur tient un cahier : « 23 h 10, livraison du boulanger. 2 h 40, alarme de la chaufferie, coupée. » Celui d'Oracle s'appelle le **journal d'alerte** (*alert log*). Il est unique, il est en texte, et il grandit toujours par la fin.

Où est-il ? La base le sait :

{{step:ch14-diag-info}}

Tout part de `ADR Base`. L'**ADR** (*Automatic Diagnostic Repository*) est l'armoire où Oracle range tout ce qui sert au diagnostic, dans une arborescence toujours identique, d'une base à l'autre :

- `Diag Trace` : le répertoire qui contient le journal d'alerte, `alert_ORCL.log`, et les fichiers de trace ;
- `Diag Alert` : le même journal, en version XML, pour les outils ;
- `Diag Incident` : les dossiers des accidents graves ;
- `Active Problem Count` et `Active Incident Count` : les deux chiffres à regarder en premier. Zéro et zéro, la nuit a été calme.

::: remember
Le répertoire se retrouve toujours avec `SELECT value FROM v$diag_info WHERE name = 'Diag Trace'`. Ne l'apprenez pas par cœur, apprenez la question.
:::

### Première lecture

On commence par la fin, avec `tail` :

{{step:ch14-tail}}

Si vous avez suivi les chapitres précédents, vous reconnaissez vos propres gestes ! Chaque instruction qui touche à la structure de la base y laisse deux lignes : l'instruction, puis `Completed:` si elle a réussi. Et quand elle échoue, `signalled during:` précédé du numéro de l'erreur.

::: info
Dans la vraie vie, gardez une fenêtre ouverte avec `tail -f` sur ce fichier pendant toute opération délicate. Les lignes s'y ajoutent sous vos yeux, et le journal en dit souvent plus que la réponse affichée à l'écran.
:::

### Quatre questions, quatre recherches

Un journal de plusieurs années fait des centaines de milliers de lignes. On ne le lit pas, on l'interroge.

**La base a-t-elle redémarré, et combien de fois ?**

{{step:ch14-demarrages}}

Le nombre au début de chaque ligne est son numéro dans le fichier. Si un matin vous trouvez ici un démarrage que personne n'a demandé, vous tenez le début de votre enquête.

**Qui a changé un réglage ?** Ou du moins, quel réglage a été changé :

{{step:ch14-qui-a-change}}

Voilà toute l'histoire du chapitre 8, avec nos commentaires, nos portées, et même notre gaffe de 8 Go. Le jour où l'on vous jure que « personne n'a rien touché », c'est ici que vous vérifiez.

**Y a-t-il eu des erreurs ?** Provoquons-en une. Mme Sapin fait compter les cacahuètes des minibars, dans un tablespace beaucoup trop petit :

{{step:ch14-panne}}

L'utilisateur a vu l'erreur à l'écran. Il a peut-être cliqué sur « OK » sans la lire. Le journal, lui, l'a notée :

{{step:ch14-grep}}

L'option `-B 1` de `grep` ajoute la ligne qui précède chaque résultat : l'instruction fautive, ou la date.

::: warning
Regardez bien l'orthographe. À l'écran, l'erreur s'appelait `ORA-01653`, avec cinq chiffres ; dans le journal, `ORA-1653`, sans le zéro. Si vous cherchez la première forme, vous ne trouverez rien et vous conclurez, à tort, que tout va bien. Cherchez `ORA-` tout court.
:::

**Que veut dire ce numéro ?** Oracle fournit un petit dictionnaire, `oerr` :

{{step:ch14-oerr}}

`Cause`, puis `Action`. La réponse n'est pas toujours aussi limpide que celle-ci, mais elle est toujours meilleure qu'un forum de 2004.

### Lire le journal en SQL

Vous n'avez pas toujours un accès au serveur. La vue `V$DIAG_ALERT_EXT` donne le même contenu depuis SQL\*Plus, et avec elle, tout ce que vous savez faire en SQL : trier, filtrer, compter.

{{step:ch14-ext}}

Les trois dernières erreurs, de la plus récente à la plus ancienne. Remplacez le filtre par une date et vous répondrez à « que s'est-il passé entre deux et trois heures du matin ? ».

### adrci, le bibliothécaire

L'ADR contient plus que le journal, et il a son propre outil, `adrci`. Il commence par vous demander de quelle « maison » (*home*) vous voulez parler, car la base et le listener ont chacun la leur :

{{step:ch14-adrci-homes}}

On en choisit une, et on demande par exemple les dernières lignes du journal :

{{step:ch14-adrci-alert}}

Mais son vrai talent est ailleurs. Quand Oracle rencontre une erreur interne, un défaut qui n'est pas de votre fait, comme `ORA-00600` ou `ORA-07445`, il ouvre un **incident** : un dossier complet avec tout ce qu'il savait à cet instant. `adrci` les liste :

{{step:ch14-adrci-incident}}

`0 rows fetched` : aucun dossier ouvert. Le jour où il y en a un, c'est ce dossier que le support d'Oracle vous réclamera, et `adrci` sait l'emballer dans un fichier zip (les commandes `ips`).

::: info
Pour s'y retrouver : un **incident** est un accident, un **problème** est une famille d'accidents. Cinquante fois la même erreur interne dans la nuit, c'est un problème et cinquante incidents.
:::

### Les fichiers de trace

À côté du journal, le répertoire contient des fichiers `.trc`. Ce sont des **traces** : le récit détaillé d'un seul processus. Le journal d'alerte est le cahier du veilleur ; la trace est le rapport complet de l'intervention des pompiers.

Le chemin de la vôtre est déjà affiché plus haut, à la ligne `Default Trace File` : le nom de l'instance, `ora`, puis le numéro de votre processus. Quand le journal d'alerte écrit `Errors in file …`, il vous donne l'adresse exacte du rapport à ouvrir.

Faisons un peu de ménage avant l'exercice :

{{step:ch14-nettoyer}}

### À vous de jouer

Un bon veilleur fait une ronde. Le vôtre sera un script.

1. Écrivez `/home/oracle/scripts/ronde.sh`, qui affiche le nombre d'erreurs du journal d'alerte, puis les plus fréquentes. (Indice : `sort | uniq -c | sort -rn`.)
2. Question bonus : combien de fois la base a-t-elle changé de groupe de journaux depuis le début ? Au moment du changement, le journal écrit `advanced to log sequence`.

#### Correction

{{step:ch14-exo-script}}

`uniq -c` compte les lignes identiques qui se suivent, d'où le premier `sort` ; le second les range de la plus fréquente à la plus rare. Nous confierons ce genre de tâche à un planificateur au chapitre suivant.

{{step:ch14-exo-journaux}}

Ce second chiffre paraît anodin. Dans une base de production, s'il passe soudain de dix par jour à deux cents, quelque chose s'est mis à écrire énormément, et vous aurez envie de savoir quoi.

### En résumé

- Le **journal d'alerte** raconte la vie de la base : démarrages, changements de réglage, opérations de structure, erreurs.
- Son emplacement se demande à `V$DIAG_INFO`.
- Dedans, les erreurs perdent leurs zéros : `ORA-1653`. Cherchez `ORA-`.
- `oerr ora numéro` explique une erreur, avec sa cause et l'action conseillée.
- `adrci` gère l'armoire du diagnostic. Un **incident** est le dossier d'une erreur interne, à transmettre au support.
- Le premier réflexe devant une panne n'est pas de redémarrer. C'est de **lire**.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| où sont le journal et les traces | `V$DIAG_INFO` |
| le contenu du journal, en SQL | `V$DIAG_ALERT_EXT` |
| les incidents et les problèmes | `V$DIAG_INCIDENT`, `V$DIAG_PROBLEM`, `adrci` |
| le sens d'une erreur | `oerr ora numéro` |

## Choisir la forme d'une ligne

Depuis le chapitre 3, nous lisons des lignes qui ont toutes la même allure :

```text
Dec 23 15:34:48 srv-web root: Fumee dans l'atelier
```

La date, la machine, le programme, le message. Nous n'avons jamais choisi cette forme : nous l'avons trouvée en arrivant. Elle a pourtant de vrais défauts, et nous avons déjà tout ce qu'il faut pour les corriger.

### Le procès d'une vieille ligne

Que manque-t-il à cette ligne ?

- **L'année.** Le 23 décembre, d'accord, mais de quelle année ? La question fait sourire aujourd'hui. Elle fait moins rire le jour où l'on ressort une vieille sauvegarde.
- **Le fuseau horaire.** 15:34 à Paris, ou 15:34 en temps universel ? Rien ne le dit.
- **La gravité.** Nous l'avons découvert au chapitre précédent : une fois la ligne écrite, elle est perdue.

Il y a un quatrième défaut, plus discret. Pour mettre bout à bout les journaux de plusieurs machines, nous comptons sur `sort`. Or `sort` trie par ordre alphabétique :

{{step:ch15-avril}}

Avril avant mars ! `sort` ne sait pas que `Apr` et `Mar` sont des mois. Pour lui, ce sont des mots, et A vient avant M.

D'où vient donc cette forme ? D'une ligne du fichier de configuration d'Ubuntu :

{{step:ch15-coupable}}

*Traditional file format*, « le format de fichier traditionnel ». Et regardez le nom de ce réglage : `Template`, un **modèle**. Nous en avons déjà écrit un, `ParMachine`, pour fabriquer un nom de fichier. Un modèle est un texte à trous, et rien n'interdit de s'en servir pour fabriquer… une ligne.

### Notre première ligne

Donnons à nos modèles leur propre fichier, `22-formes.conf`. Le nombre est petit pour une bonne raison, vue au chapitre 13 : un modèle doit être défini avant d'être utilisé.

{{step:ch15-ligne}}

Vous reconnaissez les trous entre `%`, et la forme `%propriété:début:fin:options%`. Dans l'ordre :

| Morceau | Ce qu'il écrit |
| --- | --- |
| `%TIMESTAMP:::date-rfc3339%` | la date, sous la forme `2026-12-23T15:45:08+00:00` |
| `%HOSTNAME%` | le nom de la machine |
| `%syslogseverity-text%` | la gravité, en mot |
| `%syslogtag%` | l'étiquette : le programme et son numéro |
| `%msg:::sp-if-no-1st-sp%` | une espace, si le message n'en a pas déjà une au début |
| `%msg:::drop-last-lf%` | le message, sans retour à la ligne final |
| `\n` | le retour à la ligne |

::: question
Pourquoi `%msg%` apparaît-il deux fois ? Le message ne va-t-il pas être écrit en double ?
:::

Non. L'option `sp-if-no-1st-sp` (*space if no first space*) n'écrit pas le message : elle n'écrit **que** l'espace manquante, ou rien du tout. Certains programmes envoient ` Failed password`, avec une espace au début, d'autres non ; sans cette précaution, on lirait parfois `root:Fumee`. Vous n'avez pas à l'inventer : tous les modèles de rsyslog finissent par ces deux morceaux, recopiez-les.

::: warning
N'oubliez pas le `\n`. Sans lui, rsyslog écrirait tous les messages à la suite les uns des autres, sur une seule ligne interminable.
:::

La date mérite qu'on s'y arrête. `rfc3339` est la forme que nous avions rencontrée dans les messages RFC 5424, au chapitre 6 : l'année, le mois, le jour, un `T`, l'heure, puis l'écart avec le temps universel. `+00:00` veut dire « aucun écart ». En partant du plus grand, l'année, pour aller vers le plus petit, la seconde, l'ordre alphabétique devient aussi l'ordre du temps. `sort` ne se trompera plus.

Il reste à dire à nos règles de s'en servir, avec le paramètre `template`. Il y a trois actions à modifier ; `sed` les corrige d'un coup :

{{step:ch15-brancher}}

L'action des tiroirs porte maintenant deux modèles : `dynaFile="ParMachine"` fabrique le **nom du fichier**, `template="Ligne"` fabrique la **ligne** qu'on y écrit.

Essayons, avec un message de chaque famille :

{{step:ch15-essai}}

{{step:ch15-essai-cisco}}

{{step:ch15-essai-vu}}

Voilà des lignes qui se suffisent à elles-mêmes ! L'année, le fuseau, la gravité, tout y est. Remarquez l'heure de `SW-BUREAU`, avec ses millièmes de seconde : c'est son réglage d'usine, `datetime msec`, que nous avions croisé au chapitre 4. `rfc3339` garde la précision que l'expéditeur a donnée, sans en inventer.

Et la question restée sans réponse au début du chapitre 14, « laquelle de ces lignes est la critique ? », se règle désormais avec un simple `grep` :

{{step:ch15-crit}}

::: info
Les lignes déjà écrites gardent leur ancienne forme : dans un même fichier, les deux se côtoient. Quand on change de forme sur un serveur en service, on le fait donc de préférence au moment où les fichiers sont neufs. Et nous n'avons pas touché à `/var/log/syslog` ni à `/var/log/auth.log` de `SRV-LOGS` : beaucoup de programmes les lisent, et s'attendent à la forme traditionnelle.
:::

### Deux heures pour un message

Voici une question qui a l'air bête : à quelle heure ce message a-t-il eu lieu ?

Il y a en fait **deux** réponses. L'heure à laquelle l'expéditeur l'a **écrit**, et l'heure à laquelle `SRV-LOGS` l'a **reçu**. rsyslog connaît les deux :

- `timereported` est l'heure inscrite dans le message par l'expéditeur. `TIMESTAMP` en est un autre nom ;
- `timegenerated` est l'heure de `SRV-LOGS` au moment de la réception.

Montrons les deux dans le fichier d'alertes. Nous allons en profiter pour écrire le modèle autrement. La forme `string`, sur une seule ligne, devient vite illisible ; la forme `list` place un morceau par ligne, `property` pour un trou et `constant` pour du texte :

{{step:ch15-alerte}}

C'est plus long, mais on voit tout. Les options y ont un nom clair : `caseConversion="upper"` met la gravité en majuscules, `spIfNo1stSp` et `dropLastLf` sont nos deux précautions de tout à l'heure. Aux deux formes correspond le même résultat ; prenez celle que vous relirez le plus facilement.

{{step:ch15-alerte-brancher}}

Maintenant, l'expérience. `PC-ADMIN` envoie une alerte, puis on débranche son câble. Il en écrit une seconde, seul dans son coin. Vingt secondes plus tard, on le rebranche :

{{step:ch15-normal}}

{{step:ch15-coupure}}

Laissons-lui une minute pour se remettre, et comparons :

{{step:ch15-coupure-vu}}

Pour le premier message, les deux heures se confondent. (Il est en double, vous savez pourquoi.) Pour le second, il s'est écoulé **trente secondes** entre l'écriture et la réception. Le message attendait dans la file de `PC-ADMIN`, que nous avons installée au chapitre 9.

::: question
Laquelle faut-il croire ?
:::

Pour savoir **quand** les choses se sont passées, l'heure d'écriture : la panne a eu lieu quand le câble a été débranché, pas quand la nouvelle nous est parvenue. Mais cette heure vient de l'expéditeur, comme son nom, et il peut se tromper, ou mentir. L'heure de réception, elle, vient de **notre** horloge.

L'écart entre les deux est instructif. Trente secondes une fois, après une panne, c'est une file qui se vide. Mais une machine dont **tous** les messages arrivent avec une heure de décalage a tout simplement une horloge déréglée. Nous apprendrons à les régler dans la partie 4.

### Des lignes pour les machines

Nos lignes sont faites pour être lues par des humains. Un programme, lui, doit deviner : où s'arrête le nom de la machine ? où commence le message ? Si nous voulons un jour confier nos journaux à un outil de recherche, mieux vaut lui donner des informations étiquetées.

Il existe pour cela une forme que presque tous les outils savent lire, le **JSON**. Chaque information y est précédée de son nom. rsyslog sait en écrire :

{{step:ch15-json}}

`outname` est le nom que portera l'information, à notre goût. `option.jsonf` et `format="jsonf"` demandent à rsyslog de s'occuper lui-même des accolades, des guillemets et des virgules.

Branchons-le un moment, dans un fichier à part, avec un message contenant exprès des guillemets :

{{step:ch15-json-brancher}}

{{step:ch15-json-essai}}

{{step:ch15-json-vu}}

Cinq étiquettes, cinq informations. Les guillemets **du message** sont précédés d'une barre oblique inverse, `\"`, pour qu'on ne les confonde pas avec ceux du JSON. C'est le genre de détail qui rend fou quand on l'écrit à la main ; `jsonf` y pense pour nous.

Pour l'instant, personne n'est là pour lire ce fichier, et il contiendrait une seconde copie de chaque message. Débranchons l'action, mais gardons le modèle : il ne coûte rien, et il resservira dans la partie 5.

{{step:ch15-json-fin}}

::: info
Quelle forme choisir ? Pour des yeux : une ligne courte, la date d'abord, et peu de colonnes. Pour un programme : du JSON. Dans les deux cas, gardez toujours la date complète avec son fuseau, le nom de la machine et la gravité. On peut retirer plus tard une information de trop ; on ne peut pas inventer celle qu'on n'a pas écrite.
:::

::: summary
- La forme traditionnelle d'une ligne n'a ni année, ni fuseau, ni gravité, et `sort` y range avril avant mars.
- Un modèle peut fabriquer une ligne. On le donne à une action avec `template="…"`.
- `date-rfc3339` écrit une date complète, dont l'ordre alphabétique est aussi l'ordre du temps.
- Un modèle `type="string"` tient sur une ligne ; un modèle `type="list"` place un morceau par ligne. Les deux finissent par un `\n`.
- `timereported` est l'heure de l'expéditeur, `timegenerated` celle de la réception. Un écart signale une panne passée, ou une horloge fausse.
- Le JSON étiquette chaque information : c'est la forme qu'attendent les outils.
:::

Tout ce que nous rangeons depuis deux parties a un point commun : ces messages ont été confiés à syslog par le programme qui parlait. Mais tous les programmes ne le font pas. La boutique en ligne, par exemple, écrit la liste de ses visiteurs dans son propre fichier, et `SRV-LOGS` n'en voit pas une ligne. Au prochain chapitre, nous irons la chercher.

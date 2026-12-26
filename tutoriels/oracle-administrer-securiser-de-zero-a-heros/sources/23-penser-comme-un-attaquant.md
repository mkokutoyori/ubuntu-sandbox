# Partie 4 : Qui a le droit de quoi ? {.part}

::: part-intro
Nous savons tenir la maison. Reste à savoir qui en possède les clés. Dans cette partie, nous allons d'abord nous introduire dans la base de l'hôtel, et ce sera affreusement facile. Puis nous refermerons les portes une à une : les comptes, les mots de passe, les droits, les rôles. À la fin, chacun aura exactement ce qu'il lui faut pour travailler, et rien de plus.
:::

## Penser comme un attaquant

Un cambrioleur ne commence pas par la porte blindée. Il fait le tour de la maison, il essaie les fenêtres, il regarde sous le paillasson. Pour protéger une base, il faut savoir faire ce tour, avec le même regard que lui.

Je vous propose donc de changer de camp, le temps d'un chapitre.

::: warning
Tout ce qui suit se fait dans **votre** laboratoire. Essayer des mots de passe sur le serveur de quelqu'un d'autre sans son accord écrit est un délit, même « pour voir », même si l'on ne touche à rien.
:::

### Le client de la chambre 104

Un client s'ennuie dans sa chambre. Il a un ordinateur, le wifi de l'hôtel, et de la curiosité. Dans notre lab, c'est la machine `PC-VISITEUR`. Ouvrez son terminal. Première question du visiteur : qu'y a-t-il au bout du fil ?

{{step:ch23-nmap}}

L'outil `nmap` frappe à des portes et note celles qui s'ouvrent. Le port 1521 est ouvert, et il vous dit même son métier : `oracle-tns`. Notre visiteur sait maintenant qu'une base Oracle l'attend.

Première faute, et elle n'est pas dans la base : **pourquoi l'ordinateur d'un client de l'hôtel peut-il parler au serveur ?** Nous y reviendrons dans la partie 6. Continuons.

### Sous le paillasson

Notre visiteur n'est pas un génie. Il a tapé « mots de passe Oracle par défaut » dans un moteur de recherche, et il a essayé, pour chaque nom, le mot de passe le plus bête possible :

{{step:ch23-essais}}

Quatre réussites en cinq essais. Il lui a fallu quelques secondes.

- `scott/tiger` est public depuis des dizaines d'années ;
- `hotel`, `karim` et `tom` ont leur propre nom pour mot de passe : c'est le premier essai de n'importe qui.

::: info
Les options `-s` et `-L` de `sqlplus` évitent la bannière et limitent la connexion à une seule tentative : c'est commode dans un script… pour vous comme pour lui.
:::

### Le butin

Lequel de ces quatre comptes choisiriez-vous ? Notre visiteur les essaie tous, et il finit par tomber sur le bon :

{{step:ch23-cartes}}

Voilà. Tous les clients, tous les numéros de carte, en clair. Aucun « piratage » là-dedans, aucune ligne de code mystérieuse : un nom, un mot de passe, une requête. **La plupart des fuites de données ressemblent à cela**, et non à ce que l'on voit au cinéma.

### L'ennemi n'est pas toujours dehors

Poursuivons le tour du propriétaire, depuis l'intérieur cette fois. Karim est réceptionniste. Il est honnête. Mais que *pourrait*-il faire ?

{{step:ch23-karim}}

Il pourrait s'augmenter. Personne ne lui a jamais donné le droit de modifier les salaires, du moins pas exprès : on lui a donné `UPDATE ANY TABLE`, « modifier n'importe quelle table », parce que c'était plus rapide que de réfléchir. Heureusement, nous avons terminé par un `ROLLBACK`.

Et `SCOTT`, qui n'a aucun privilège particulier ?

{{step:ch23-public}}

Il lit les salaires de tout le monde ! Quelqu'un a donné ce droit à `PUBLIC`, c'est-à-dire à tous les comptes, présents et à venir.

::: remember
On distingue quatre visages derrière une fuite : l'**intrus** venu de l'extérieur, l'**employé** qui abuse de ses droits, l'**ancien** dont le compte vit toujours, et la **maladresse** de quelqu'un de parfaitement honnête. Des droits réduits au nécessaire protègent des quatre à la fois.
:::

### Passer du côté du gardien

Bonne nouvelle : tout ce que l'attaquant cherche, le dictionnaire vous le dit, et plus vite qu'à lui. Oracle connaît la liste des mots de passe d'origine, et sait vous dire qui les utilise encore :

{{step:ch23-defpwd}}

Remarquez l'absence de `HOTEL`, `KARIM` et `TOM`. `DBA_USERS_WITH_DEFPWD` connaît les mots de passe **d'usine**, pas les mots de passe idiots. Pour ceux-là, il nous faudra un profil : c'est le chapitre 25.

Et les droits trop larges ? Leur nom les trahit, ils contiennent presque tous le mot `ANY` :

{{step:ch23-any}}

`TOM` ne figure pas dans la liste, alors qu'il est le plus dangereux de tous. C'est qu'il tient ses pouvoirs d'un **rôle**, `DBA`, et non de droits directs. Chercher les droits de quelqu'un demande de regarder à deux endroits, et c'est un piège dans lequel tombent même des audits très chers. Nous apprendrons à l'éviter au chapitre 27.

### Le plan de bataille

La sécurité n'est pas un mur, mais des couches d'oignon : si l'une cède, la suivante tient encore.

| Couche | La question | Partie |
|--------|-------------|--------|
| Les comptes et les droits | qui êtes-vous, et que pouvez-vous faire ? | 4 |
| Les données | et si quelqu'un passait quand même ? | 5 |
| Le réseau et le système | qui peut frapper à la porte ? | 6 |
| La surveillance | saura-t-on ce qui s'est passé ? | 7 |

### En résumé

- La plupart des intrusions utilisent un compte valide avec un mauvais mot de passe.
- Le danger vient aussi de l'intérieur, et de la simple maladresse.
- `DBA_USERS_WITH_DEFPWD` montre les comptes qui ont gardé leur mot de passe d'usine.
- Les droits en `ANY` portent sur **toute** la base : ils sont presque toujours de trop.
- Ce que l'on donne à `PUBLIC`, on le donne à tout le monde, y compris à ceux qui n'existent pas encore.

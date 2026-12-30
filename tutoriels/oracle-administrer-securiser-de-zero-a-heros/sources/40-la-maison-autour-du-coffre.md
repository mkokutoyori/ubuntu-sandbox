## La maison autour du coffre

Récapitulons. Le listener choisit ses appelants. Les conversations sont chiffrées. La base n'appelle plus n'importe qui. Les données sont masquées, cloisonnées, enfermées dans des fichiers illisibles.

Très beau coffre. Et si quelqu'un passait… par le mur ?

Une base Oracle, vue depuis Linux, ce n'est que cela : des fichiers dans un dossier, des programmes qui tournent, un port ouvert. Celui qui commande à Linux n'a pas besoin de connaître Oracle. Il ne force pas le coffre : il l'emporte sous le bras.

Dans ce chapitre, nous faisons le tour de la maison, une lampe à la main. Cinq portes à vérifier : les **fichiers**, le **groupe `dba`**, **sudo**, les **programmes** qui tournent pour rien, et le **réseau**. Puis nous fermerons cette partie avec un TP.

### Première porte : les fichiers

Voici les fichiers de la base, tels que Linux les voit :

{{step:ch40-oradata}}

Vous connaissez ces lettres depuis vos débuts sous Linux ; relisons-les quand même. `-rw-r-----` se découpe en trois : le propriétaire (`oracle`) lit et écrit, le groupe (`oinstall`) lit, et **les autres n'ont rien**. C'est Oracle lui-même qui crée ses fichiers ainsi.

Paul fait un stage au service informatique. Il a un compte sur le serveur depuis le chapitre 28, et aucun droit particulier. Peut-il emporter un fichier ?

{{step:ch40-paul-refuse}}

Non. Tout va bien. Jusqu'à mardi.

### « Ça marche, maintenant »

Mardi, Bruno installe un script de surveillance qui mesure la taille des fichiers de la base. Le script affiche `Permission denied`. Bruno tape alors la commande la plus célèbre, et la plus regrettée, du monde Linux :

{{step:ch40-chmod}}

`-R` pour « tous les sous-dossiers », `755` pour « tout le monde peut lire ». Le script fonctionne. La base aussi : aucune erreur, aucun message, aucun utilisateur mécontent. Bruno passe à autre chose.

Paul, qui est curieux, refait son essai :

{{step:ch40-paul-vole}}

Cette fois, il a tout. Et regardez bien ce qu'il a pris : `hotel01.dbf`, le fichier des données de l'hôtel, **et** `cwallet.sso`, le portefeuille qui l'ouvre.

::: question
**Mais le fichier est chiffré ! Nous l'avons fait au chapitre 34.**

Il l'est toujours. Seul, il ne vaut rien. Mais souvenez-vous de ce qu'est `cwallet.sso` : la version du coffre à *ouverture automatique*, celle qui permet à la base de démarrer sans personne pour taper le mot de passe. Elle s'ouvre toute seule pour la base… et pour quiconque la recopie. Le chiffrement protège un fichier volé **sans sa clé**. Laisser les deux lisibles, c'est poser la clé sur la serrure.
:::

::: warning
Bruno a eu de la chance dans son malheur : il n'a pas touché à `$ORACLE_HOME`, le dossier des programmes. Certains y portent des droits très particuliers, et un `chmod -R` les efface. La base refuse alors les connexions avec des messages incompréhensibles, et la réparation passe souvent par une réinstallation. Règle simple : **jamais de `chmod -R` dans un dossier d'Oracle.**
:::

### Retrouver ce qui dépasse

Comment s'en rendre compte, quand rien ne tombe en panne ? En cherchant. La commande `find` sait filtrer par droits : `-perm /o=r` veut dire « lisible par les autres ».

{{step:ch40-chercher}}

Tous ces noms ont une raison d'être secrets : les données (`.dbf`), les journaux (`.log`, qui contiennent toutes les modifications), les fichiers de contrôle (`.ctl`), et les coffres. Remettons les droits d'origine :

{{step:ch40-reparer}}

- `640` pour les fichiers de la base : lecture et écriture pour `oracle`, lecture pour son groupe, rien pour les autres ;
- `700` et `600` pour le dossier du coffre et son contenu : `oracle`, et personne d'autre ;
- `shred` efface les copies de Paul, en les écrasant d'abord.

La dernière recherche ne trouve plus rien. Bien.

::: question
**Et si Paul a déjà envoyé les fichiers ailleurs ?**

Alors il faut le traiter comme un vol, pas comme une maladresse. Une clé qui a été copiée est une clé perdue : on change la clé principale et le mot de passe du coffre (chapitre 34), on change les mots de passe contenus dans la base, et l'on prévient la direction. Réparer les droits évite le prochain vol, pas celui d'hier.
:::

### Deuxième porte : le groupe `dba`

Au chapitre 28, nous avons vu une phrase inquiétante : *quiconque appartient au groupe `dba` possède la base entière*. Paul aimerait voir si la base est démarrée. Bruno veut bien faire :

{{step:ch40-dba}}

Regardez ce que Paul vient de recevoir, sans qu'on lui demande le moindre mot de passe :

{{step:ch40-paul-sys}}

`SYS`. Les cartes complètes. Les vues par métier, la VPD, le masquage : `SYS` passe à travers tout. Le listener n'a même pas été dérangé, puisque Paul est déjà dans la maison. Bruno n'a pas donné un « petit droit de regard », il a donné **la base**.

Il n'y a pas de demi-mesure dans ce groupe. On n'y met que le compte `oracle` et, si l'organisation l'exige, les administrateurs nommés. Retirons Paul :

{{step:ch40-retirer}}

`ORA-01017` : pour la base, il redevient un inconnu.

::: info
**Attention aux sessions ouvertes.** Linux lit la liste des groupes au moment où l'on se connecte. Si Paul avait déjà un terminal ouvert, il y garderait son badge jusqu'à ce qu'il le ferme. Quand on retire un droit pour de bon, on ferme aussi les sessions.
:::

### Troisième porte : sudo

Paul a pourtant une vraie demande : savoir si le téléphone fonctionne. `sudo` permet d'exécuter **une** commande sous l'identité de quelqu'un d'autre. C'est le bon outil, à condition d'être précis.

Écrivons d'abord un tout petit programme, qui fait une seule chose. Il appartient à `root`, et Paul ne peut pas le modifier. Puis la règle :

{{step:ch40-sudo}}

La ligne se lit ainsi : « `paul`, sur toutes les machines (`ALL`), peut devenir `oracle`, sans mot de passe (`NOPASSWD`), pour lancer `/usr/local/bin/etat-listener` ». Et **rien d'autre**. `visudo -c` relit tous les fichiers et signale les fautes ; ne sautez jamais cette étape, car un fichier `sudoers` mal écrit peut priver tout le monde de `sudo`.

{{step:ch40-sudo-test}}

Il voit l'état du listener. Et quand il essaie de l'arrêter, `sudo` exige un mot de passe et refuse. (`-n` veut dire « ne me pose pas de question, réponds tout de suite ».)

::: error
**Les règles sudo qui donnent tout sans le dire :**

- `paul ALL=(oracle) NOPASSWD: ALL` : Paul devient `oracle`, donc `SYS` ;
- `… NOPASSWD: /…/bin/sqlplus` : pareil, puisque `sqlplus / as sysdba` n'a besoin de rien d'autre. Et la commande `HOST` de SQL*Plus ouvre un shell ;
- `… NOPASSWD: /home/paul/script.sh` : Paul peut réécrire le script, donc lui faire dire ce qu'il veut.

Beaucoup de programmes savent en lancer d'autres : `vi`, `less`, `find`… Une bonne règle désigne un programme **fermé**, que son bénéficiaire ne peut pas modifier.
:::

### Quatrième porte : ce qui tourne pour rien

Chaque programme qui écoute sur le réseau est une porte de plus, avec ses propres failles. Lesquels sont ouverts sur `srv-ora` ?

{{step:ch40-ecoute}}

Lisons les colonnes utiles : l'adresse et le port d'écoute, puis le programme. Quand l'adresse commence par `127.`, seul le serveur lui-même peut l'atteindre. Avec `0.0.0.0` (ou `[::]`, son équivalent en IPv6), tout le réseau le peut.

Deux programmes se mettent donc hors de cause tout seuls : `systemd-resolve`, qui traduit les noms, et `chronyd`, qui tient l'heure (des journaux sans heure juste ne valent rien). Ils n'écoutent que le serveur lui-même. Restent les autres :

| Port | Programme | Verdict |
|---|---|---|
| 1521 | `tnslsnr` | le listener : c'est notre métier |
| 22 | `sshd` | l'administration à distance : utile, à réserver au bureau |
| 1812, 1813 | `freeradius` | … pardon ? |

FreeRADIUS sert à authentifier les gens sur un réseau wifi. Que fait-il sur le serveur de base de données ? Personne ne le sait. Quelqu'un l'a sans doute essayé un jour, puis oublié. On demande autour de soi, on attend la réponse, et l'on ferme :

{{step:ch40-radius}}

`disable` l'empêche de repartir au prochain démarrage, `--now` l'arrête tout de suite. Il faut les deux : l'arrêter seulement, c'est le retrouver après la prochaine coupure de courant.

### Cinquième porte : le réseau

Depuis le chapitre 37, le visiteur se fait raccrocher au nez : `TNS-12547`. Mais le listener *décroche*, et le port se voit depuis toute la maison. Plaçons un gardien devant lui.

Le pare-feu de Linux examine chaque message qui arrive, **avant** qu'un programme le reçoive. `ufw` est la façon la plus simple de lui parler. Par défaut, il est éteint. Écrivons nos règles d'abord, et allumons-le ensuite :

{{step:ch40-ufw-regles}}

- trois machines ont le droit d'appeler le port 1521 : l'application, le bureau de l'administrateur et le coffre des sauvegardes. Les mêmes que sur la liste du listener ;
- le port 22 n'est ouvert qu'à `PC-ADMIN` ;
- `default deny incoming` : tout le reste est refusé. C'est la règle la plus importante. On n'énumère pas ce qui est interdit, on énumère ce qui est **permis**. Notez le mot `incoming` : les appels *sortants* du serveur, eux, ne changent pas.

::: warning
**L'ordre compte.** Si vous administrez le serveur à distance et que vous allumez le pare-feu *avant* d'avoir autorisé le port 22, vous venez de scier la branche. Votre session se fige, et il faut marcher jusqu'à la salle des machines. Tous les administrateurs l'ont fait une fois.
:::

Allumons :

{{step:ch40-ufw-activer}}

(`--force` évite seulement la question de confirmation.) Que voit le visiteur, à présent ?

{{step:ch40-visiteur}}

`filtered`. Hier, `nmap` disait `open`. Il ne sait même plus s'il y a quelque chose derrière. L'option `-Pn` lui demande de ne pas vérifier d'abord que la machine est allumée : sans elle, il conclurait qu'il n'y a personne. Et avec l'outil d'Oracle ?

{{step:ch40-visiteur-tnsping}}

(Sur un vrai réseau, armez-vous de patience : la réponse n'arrive qu'au bout d'une minute.) Le message a changé, et cette différence vous servira un jour de panne :

| Le client lit | Ce qui se passe |
|---|---|
| `TNS-12541: no listener` | la machine répond « personne à ce numéro » : listener arrêté, ou mauvais port |
| `TNS-12547: lost contact` | on a décroché, puis raccroché : liste des invités du listener |
| `TNS-12535: operation timed out` (`ORA-12170` dans SQL*Plus) | silence total : un pare-feu avale les messages |

Le visiteur est dehors. Vérifions les bons clients, parce qu'un pare-feu qui bloque tout le monde est très facile à écrire :

{{step:ch40-appli}}

{{step:ch40-admin}}

Et le gardien tient un carnet :

{{step:ch40-journal}}

L'adresse du curieux (`SRC`), la nôtre (`DST`), et le port qu'il voulait (`DPT`). Gardez ce journal en tête : la partie 7 parle justement de ce que l'on fait des traces.

::: question
**Le pare-feu et la liste du listener disent la même chose. À quoi bon garder les deux ?**

À survivre à une erreur. Un jour, quelqu'un éteindra le pare-feu « pour un test ». Un jour, une faute de frappe rendra la liste du listener muette. Les deux le même jour, c'est beaucoup plus rare. Cela s'appelle la **défense en profondeur**, et le TP qui suit va vous le montrer en vrai.
:::

### TP : l'expert de l'assurance

La lettre est arrivée ce matin. L'assurance de l'hôtel envoie un expert vendredi. Il ne lira pas vos explications : il branchera son ordinateur, il regardera les fichiers, et il conclura.

Vous êtes tranquille, tout vient d'être fait. Seulement voilà : vous avez pris trois jours de congé, et Bruno a « dépanné ». Pour vivre cette aventure, collez ceci sur `srv-ora`, en `root`. (Et promettez de ne pas trop lire !)

{{step:ch40-tp-bruno}}

Rien n'est en panne. L'hôtel travaille. **Cinq** protections de cette partie ont pourtant sauté.

Votre mission :

1. Mettez-vous à la place de l'expert : que voit-on depuis l'ordinateur du visiteur ? Corrigez.
2. Les échanges sont-ils toujours chiffrés *obligatoirement* ?
3. La base peut-elle de nouveau appeler n'importe qui ?
4. Qui peut devenir `SYS` sans mot de passe ?
5. Reste-t-il un fichier secret lisible par tous ?
6. Prouvez que l'application et l'administrateur travaillent encore, et que le visiteur est dehors.

Prenez votre temps. Notez chaque commande : un contrôle que l'on sait refaire vaut mieux qu'un contrôle que l'on a réussi une fois.

#### Correction

**1. Depuis le hall.** On commence par le dehors, comme l'expert :

{{step:ch40-tp-visiteur}}

`open` ! Le pare-feu laisse passer tout le monde. Mais regardez la deuxième réponse : `TNS-12547`. Le listener, lui, raccroche toujours. Voilà la défense en profondeur : une barrière est tombée, l'autre a tenu, et personne n'est entré. Cherchons la règle en trop :

{{step:ch40-tp-ufw}}

`1521/tcp ALLOW Anywhere` : « de n'importe où ». La règle est retirée, la liste précise demeure.

**2. Le chiffrement.** Un piège ! Si vous avez vérifié une connexion, vous l'avez trouvée chiffrée. Il fallait lire la règle, pas seulement l'effet du jour :

{{step:ch40-tp-chiffrement}}

`REQUESTED` : « j'aimerais bien ». Un seul client qui refuse, et ses données voyageraient en clair, sans une erreur. `REQUIRED` est revenu.

**3. Les appels vers le dehors.** La requête de surveillance du chapitre 39 répond en une seconde :

{{step:ch40-tp-aces}}

La ligne `PUBLIC` sur `*` a rendu le téléphone à tout le monde. Il ne reste que la météo.

**4. Les `SYS` sans mot de passe.** Une seule question à poser à Linux :

{{step:ch40-tp-dba}}

`bob` est un simple compte du serveur. Il n'avait rien à faire là. Et vous n'auriez rien vu en cherchant dans la base : `DBA_USERS` ne connaît pas le groupe `dba`.

**5. Les fichiers.** La même recherche que tout à l'heure, sur tout le dossier d'Oracle :

{{step:ch40-tp-fichiers}}

`orapwORCL`, le fichier de mots de passe du chapitre 28. Il contient l'empreinte de celui de `SYS` : un voleur peut l'emporter, et essayer des millions de mots de passe chez lui, tranquillement, sans jamais bloquer le compte.

**6. La preuve.** D'abord ceux qui doivent travailler :

{{step:ch40-tp-appli}}

{{step:ch40-tp-admin}}

Puis celui qui ne doit pas entrer :

{{step:ch40-tp-dehors}}

Vendredi, l'expert a branché son ordinateur dans le hall. Il a attendu une minute, puis il l'a rangé. « C'est la première fois cette année », a-t-il dit à Mme Sapin.

Il a seulement ajouté une question, en remettant son manteau : *« Et si quelqu'un entrait quand même, vous le sauriez ? »* C'est tout le sujet de la partie 7.

### En résumé

- La base est faite de fichiers Linux : celui qui les lit n'a pas besoin d'Oracle ;
- `640` pour les fichiers de la base, `700` et `600` pour le coffre ; jamais de `chmod -R` chez Oracle ;
- un fichier chiffré volé **avec** son `cwallet.sso` est un fichier lisible ;
- le groupe `dba` donne toute la base, sans mot de passe : on y met `oracle`, et presque personne d'autre ;
- une règle `sudo` désigne un programme précis, que son bénéficiaire ne peut ni modifier ni détourner ;
- ce qui ne sert pas s'arrête **et** se désactive : `systemctl disable --now` ;
- le pare-feu refuse tout, sauf une liste courte ; on autorise le port 22 avant de l'allumer ;
- deux barrières qui disent la même chose ne font pas double emploi : elles tombent rarement ensemble.

| Vous cherchez… | Regardez… |
|---|---|
| les fichiers trop ouverts | `find … -perm /o=r` |
| qui peut devenir `SYS` | `getent group dba` |
| ce que quelqu'un peut faire avec sudo | `sudo -l`, `/etc/sudoers.d` |
| les programmes qui écoutent | `ss -tulnp` |
| ce qui démarre tout seul | `systemctl list-unit-files --state=enabled` |
| les règles du pare-feu | `ufw status` |
| les visiteurs refoulés | `/var/log/ufw.log` |

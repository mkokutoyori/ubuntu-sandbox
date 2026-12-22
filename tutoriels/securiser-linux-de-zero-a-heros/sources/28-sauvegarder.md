## Sauvegarder, et surtout restaurer

Vendredi, 18 heures. La salle d'attente est vide, Camille fait un peu de ménage sur le serveur, et tape une ligne trop vite. Ou bien un rançongiciel vient de tout chiffrer. Ou bien le disque, qui avait sept ans, a rendu l'âme. Peu importe : lundi matin, les dossiers des patients doivent être là.

Tout ce que nous avons construit depuis le chapitre 1 sert à éviter ce moment. Ce chapitre part du principe qu'il **arrivera quand même**. Un professionnel de la sécurité ne se demande pas *si*, mais *quand*, et surtout : combien de temps pour repartir ?

### La règle du 3-2-1

Elle tient en une ligne, et elle a sauvé plus d'entreprises que tous les antivirus réunis :

- **3** copies des données : l'original, et deux autres ;
- sur **2** supports différents, pour qu'une même panne ne les emporte pas toutes ;
- dont **1** ailleurs, parce qu'un incendie ne fait pas de tri.

On lui ajoute aujourd'hui une condition : l'une des copies doit être **hors d'atteinte** de celui qui a pris le serveur. Les rançongiciels modernes commencent par chercher les sauvegardes et les détruisent *avant* de chiffrer le reste. Une copie que `SRV-TILLEULS` peut effacer n'est pas une sauvegarde : c'est une deuxième victime.

::: question
Mais si `SRV-TILLEULS` peut envoyer ses sauvegardes, il peut bien se connecter au serveur de sauvegarde, non ? Alors le pirate aussi.
:::

C'est tout le problème, et il a une solution élégante : la boîte aux lettres. Le facteur peut **glisser** une enveloppe dans la fente ; il ne peut ni ouvrir la boîte, ni reprendre le courrier d'hier. Construisons cette fente.

<figure><img src="figures/coffre.svg" alt="Le serveur dépose dans une fente, le coffre garde, une copie part hors de la clinique"/><figcaption>SRV-TILLEULS peut déposer, jamais reprendre ni effacer</figcaption></figure>

### Une clé qui ne sait faire qu'une chose

La sauvegarde partira la nuit, sans personne pour taper une phrase secrète. Il lui faut donc une clé SSH **sans** phrase secrète, ce que je vous ai déconseillé au chapitre 11. Nous allons la rendre presque inutile à voler :

{{step:ch28-cle}}

Côté coffre, voici le travail le plus intéressant du chapitre :

{{step:ch28-recevoir}}

Prenons-le en deux temps.

**Le script.** `recevoir-sauvegarde` lit ce qui arrive (`cat`) et l'écrit dans un fichier dont **il choisit lui-même le nom** : la date, plus six caractères au hasard fournis par `mktemp`. Celui qui envoie ne décide de rien. Il ne peut donc pas viser le fichier de la veille pour l'écraser. Si rien n'arrive, le fichier vide est jeté.

**La ligne de `authorized_keys`.** Avant la clé, nous avons posé trois conditions, séparées par des virgules :

- `restrict` interdit tout ce qui n'est pas indispensable : pas de terminal, pas de tunnel, pas de relais ;
- `from="192.168.20.10"` : cette clé ne vaut que depuis `SRV-TILLEULS` ;
- `command="…"` : quoi que demande le client, `sshd` lancera **ce script, et rien d'autre**.

Vérifions. D'abord l'usage honnête, puis celui d'un pirate qui a volé la clé et tente d'effacer le coffre :

{{step:ch28-essai}}

{{step:ch28-intact}}

La première commande a déposé 18 octets. La seconde, `rm -rf /srv/depots`, a reçu pour toute réponse « rien recu » : `sshd` a ignoré la demande et lancé le script, qui n'a rien reçu. Le fichier déposé est intact. (Nous l'effaçons nous-mêmes, depuis le coffre : l'essai est fini.)

::: warning
Un pirate peut encore remplir le disque du coffre en déposant n'importe quoi, à l'infini. Nous le verrons venir : c'est le rôle de la surveillance, en fin de chapitre. Sur un vrai serveur, on ajoute un quota au compte `depot`.
:::

### Le script de la nuit

Il ne reste qu'à assembler les pièces que nous possédons déjà : `tar`, et le chiffrement du chapitre 24.

{{step:ch28-script}}

Vous reconnaissez presque tout. Les nouveautés sont dans les premières lignes, et elles méritent d'être recopiées dans tous vos scripts :

- `set -e` : à la première erreur, on **s'arrête**. Sans lui, un `tar` raté serait chiffré, signé et envoyé avec le sourire ;
- `set -o pipefail` : dans une ligne à tubes, l'échec d'un seul maillon compte comme un échec ;
- `umask 077` : tout ce que crée le script n'est lisible que par `root` ;
- `mktemp -d` et `trap … EXIT` : un dossier de travail tout neuf, effacé à la fin **quoi qu'il arrive**, même si le script s'arrête au milieu. La clé de session ne traînera donc jamais.

La dernière ligne envoie l'archive dans le tube, directement vers la fente. Remarquez ce que nous sauvegardons : les dossiers, mais aussi `/etc` et le site. Trois semaines de réglages méritent une copie, elles aussi.

Une sauvegarde que l'on doit lancer à la main est une sauvegarde que l'on oublie. Confions-la à `cron`, à 2 h 30 du matin :

{{step:ch28-cron}}

Tout ce que dit le script part dans les journaux avec l'étiquette `sauvegarde`, donc aussi dans le coffre à journaux du chapitre 26.

### Le jour où tout s'efface

::: question
Et maintenant ?
:::

Maintenant, on casse tout. Pour de vrai.

::: error
Une sauvegarde que personne n'a jamais restaurée n'existe pas. Ce n'est pas une formule : les archives vides, les clés perdues et les disques illisibles se découvrent toujours le jour où l'on en a besoin. Il faut donc provoquer ce jour soi-même, à l'heure du café.
:::

{{step:ch28-desastre}}

Plus rien, à une exception près : `acces.log` a survécu. Au chapitre 23, nous lui avions posé l'attribut `+a`, « ajout seulement », et `root` lui-même n'a pas pu l'effacer. Une bonne surprise, mais les patients, eux, ont disparu.

Allons au coffre. La dernière archive s'ouvre dans l'ordre inverse de sa fabrication : vérifier la signature, ouvrir la petite clé, puis la grande archive.

{{step:ch28-ouvrir}}

`Verified OK` d'abord : cette archive vient bien de `SRV-TILLEULS`, et personne n'y a touché. Ensuite seulement on l'ouvre. Les dossiers sont là.

::: remember
La clé `clinique.key` est la seule qui ouvre les sauvegardes. Dans le laboratoire, elle dort sur le coffre lui-même, à côté des archives qu'elle ouvre. Dans la vraie vie, sortez-la de là : une clé USB dans le coffre de la banque, une autre chez l'associée. Perdue, elle rend toutes les sauvegardes inutiles ; volée avec le coffre, elle les ouvre toutes.
:::

Reste à la rapporter. Par quel chemin ? Pas en ligne droite : le coffre n'a aucun moyen d'entrer chez `SRV-TILLEULS`, et c'est voulu. C'est Camille qui fait le trajet, avec son propre compte, depuis `PC-ADMIN` :

{{step:ch28-preparer}}

{{step:ch28-aller}}

{{step:ch28-retour}}

{{step:ch28-restaurer}}

Lisons bien cette sortie. `tar` se plaint une fois : il n'a pas pu remplacer `acces.log`, toujours protégé. C'est exactement ce que nous voulons, la version sur place est la plus récente. Tout le reste est revenu avec ses propriétaires et ses droits, `-rw-rw----` compris. Et les empreintes du chapitre 24 donnent le verdict : `patients.csv: OK`. Bit pour bit, c'est le même fichier.

Nous n'avons extrait que `srv/dossiers`. Sur un serveur peut-être compromis, remettre tout `/etc` d'un coup serait une erreur : on y remettrait aussi, qui sait, la porte dérobée de la semaine dernière.

::: info
Chronométrez-vous. Le temps qu'il vous a fallu, de la catastrophe au `OK`, est la réponse à la question de votre patron : « combien de temps serons-nous arrêtés ? ». L'autre question, « combien de travail perdrons-nous ? », a pour réponse l'âge de la dernière sauvegarde : ici, une journée au pire.
:::

### Surveiller le silence

Une sauvegarde tombe rarement en panne avec fracas. Elle s'arrête un mardi, parce qu'un disque est plein ou qu'une clé a changé, et personne ne remarque rien pendant huit mois. Il ne faut donc pas surveiller les erreurs, mais l'**absence** de succès :

{{step:ch28-fraicheur}}

Chaque matin à 8 heures, le coffre cherche une archive de moins de 26 heures (1560 minutes : une journée, plus deux heures de marge). S'il n'en trouve pas, il crie dans les journaux. C'est le **coffre** qui surveille, et non `SRV-TILLEULS` : on ne demande pas au malade de prendre son propre pouls.

La seconde ligne efface les archives de plus de trente jours. Trente, et pas trois : un rançongiciel patient peut attendre deux semaines avant de se montrer, et il vous faudra une copie d'**avant** son arrivée.

### Et la troisième copie ?

Comptons. L'original est sur `SRV-TILLEULS`, la deuxième copie sur `SRV-SAUVEGARDE`. Les deux machines sont dans la même pièce : un dégât des eaux, et tout est perdu. Il manque le **1** de la règle. Le plus simple marche très bien : deux disques USB, que Camille échange chaque vendredi. L'un est branché au coffre, l'autre dort chez elle, **débranché**. Aucun pirate n'a jamais chiffré un disque posé sur une étagère. Comme nos archives sont chiffrées et signées, elles peuvent aussi partir chez un hébergeur sans qu'il puisse les lire.

### Le bilan

{{step:ch28-bilan}}

Une nouvelle archive est partie, seuls les yeux de `root` peuvent lire le script et sa clé, et les dossiers ont retrouvé leurs droits.

Nous y sommes. La clinique a des comptes propres, une porte blindée, un pare-feu, un système dépouillé, un cadenas, des caméras et un coffre. Il ne lui manque qu'une chose : une vraie attaque. Rendez-vous au prochain chapitre, un vendredi soir.

::: summary
- Règle du **3-2-1** : trois copies, deux supports, une ailleurs ; et au moins une copie que le serveur ne peut pas effacer.
- Dans `authorized_keys`, `restrict,from="…",command="…"` réduit une clé à **un seul geste**. La commande demandée par le client est ignorée.
- Celui qui reçoit choisit le nom du fichier : on ne peut ni viser ni écraser une ancienne sauvegarde.
- Un script sérieux commence par `set -e -o pipefail`, `umask 077`, et nettoie derrière lui avec `trap … EXIT`.
- À la restauration : vérifier la signature, ouvrir, ne reprendre que ce dont on a besoin, contrôler les empreintes.
- Une sauvegarde jamais restaurée n'existe pas : faites l'exercice, chronomètre en main.
- Surveillez l'**absence** de sauvegarde, depuis le coffre, et gardez assez d'anciennes copies.
- La clé qui ouvre les sauvegardes se range loin des sauvegardes.
:::

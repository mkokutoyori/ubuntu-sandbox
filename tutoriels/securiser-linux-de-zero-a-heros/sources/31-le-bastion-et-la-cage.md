## Le bastion et la cage

Mercredi matin, chez Camille. Le tunnel fonctionne, elle est entrée sur `SRV-TILLEULS`. Et la sauvegarde ? Elle voudrait vérifier `SRV-SAUVEGARDE`, l'autre serveur :

{{step:ch31-trop-loin}}

Impossible, et c'est une bonne nouvelle : le coffre ne doit pas être joignable d'Internet. Il ne parle qu'à la clinique. Pour l'atteindre, il faut passer **par** quelqu'un qui est déjà dedans.

### La mauvaise idée, et la bonne

La mauvaise idée vient toute seule : se connecter à `SRV-TILLEULS`, y copier sa clé privée, et de là rebondir vers le coffre. Rappelez-vous le chapitre 29 : un intrus a été `root` sur `SRV-TILLEULS`. Si la clé de Camille y avait traîné, il aurait ouvert le coffre avec, et effacé les sauvegardes. Une clé privée ne se copie pas sur un serveur. Jamais.

La bonne idée s'appelle un **bastion** (on dit aussi *machine de rebond*) : une seule machine accepte les connexions de l'extérieur, et sert de passage vers les autres. Et SSH sait la traverser **sans s'y arrêter**. L'option `-J` (*jump*, sauter) ouvre une première connexion jusqu'au bastion, lui demande d'établir une simple liaison vers la destination, puis ouvre une seconde connexion à l'intérieur de la première :

```
  PORTABLE-CAMILLE ──── SSH n° 1 ──── SRV-TILLEULS ···· SRV-SAUVEGARDE
          └───────────────── SSH n° 2, chiffrée de bout en bout ─────────┘
```

Le bastion transporte des octets qu'il ne peut pas lire. La clé, elle, n'a pas bougé de l'ordinateur de Camille.

### Mise en place

Il faut un compte pour Camille sur le coffre, avec sa clé publique. Nous sommes en `root` sur `SRV-SAUVEGARDE` :

{{step:ch31-compte}}

Regardez encore le mot `from=` : cette fois, l'adresse est celle de `SRV-TILLEULS`. Vu du coffre, c'est bien de là que vient la connexion, puisque le bastion fait le dernier pas. Cette clé ne fonctionnera donc qu'en passant par lui.

Deux connexions, donc deux fois la phrase de passe. L'agent du chapitre 11 nous évite de la retaper :

{{step:ch31-agent}}

Et l'on saute :

{{step:ch31-saut}}

Une bannière (celle du bastion), puis la réponse du coffre : `srv-sauvegarde`. Une seule commande, et la clé n'a jamais quitté la maison.

### Ne plus rien taper

Personne ne retient ces adresses. Le client SSH lit un fichier de réglages, `~/.ssh/config`, où l'on donne un surnom à chaque machine :

{{step:ch31-config}}

`ssh sauvegarde`, et voilà. Chaque bloc `Host` porte un surnom, et les réglages qui vont avec : la vraie adresse (`HostName`), le compte (`User`), et le chemin (`ProxyJump`), qui peut utiliser le surnom d'un autre bloc. Les réglages s'appliquent aussi à `scp` et à `sftp`. C'est l'un des fichiers qui font gagner le plus de temps dans une vie d'administrateur.

`SSH_CONNECTION` confirme ce que nous disions : pour le coffre, le visiteur vient de `192.168.20.10`. Son journal dit la même chose :

{{step:ch31-traces}}

::: info
Pour savoir **qui** se cache derrière le bastion, on compare les deux journaux : celui du bastion donne l'heure et l'adresse d'origine, celui du coffre donne l'heure et l'empreinte de la clé. C'est une bonne raison de donner à chacun sa clé, et de synchroniser les horloges.
:::

Vérifions enfin que nous n'avons rien laissé sur le bastion :

{{step:ch31-rien-ici}}

Aucune clé privée, et `agent : []` : l'agent de Camille n'est pas visible de là-bas.

::: error
Vous croiserez souvent, sur Internet, une autre méthode : `ssh -A`, le *transfert d'agent*. Elle prête votre agent au serveur traversé. Pratique, et dangereux : pendant que vous êtes connecté, quiconque est `root` sur ce serveur peut **se servir** de votre agent pour ouvrir toutes les portes que vous pouvez ouvrir. Avec `-J`, le bastion ne reçoit rien. Oubliez `-A`.
:::

### Un autre visiteur : le poste de l'accueil

Changement de décor. La clinique s'est offert un appareil de radiographie. Il est relié à `PC-ACCUEIL`, et les images doivent être déposées sur le serveur. Il faut donc un accès pour… une machine, tenue par des gens pressés.

Que lui donner ? Un compte ordinaire ouvrirait un terminal, le droit de lire `/etc`, de se promener. Or ce poste n'a besoin que d'une chose : **déposer des fichiers dans un dossier**. C'est l'occasion d'appliquer à la lettre le principe du moindre privilège.

SSH transporte aussi des fichiers : c'est **SFTP**, un petit programme qui ressemble au FTP du chapitre 1, le chiffrement en plus. Et `sshd` sait enfermer un compte dans SFTP, et enfermer SFTP dans un dossier.

{{step:ch31-cage}}

Un compte sans terminal (`nologin`), sans mot de passe, et deux dossiers :

- `/srv/radios` : la **cage**. Elle appartient à `root`, et personne d'autre ne peut y écrire ;
- `/srv/radios/depot` : le seul endroit où le compte `radios` peut déposer. Le `2` de `2770`, vu au chapitre 7, donne au groupe `veto` les fichiers déposés : Julien pourra lire les radiographies.

La cage se décrit dans un nouveau fichier de `sshd_config.d` :

{{step:ch31-match}}

`Match` ouvre un **bloc** : ce qui suit ne vaut que pour les connexions qui remplissent la condition, ici l'utilisateur `radios`. Ligne par ligne :

| Directive | Effet |
|-----------|-------|
| `AuthorizedKeysFile /etc/ssh/cles/%u` | sa clé est rangée hors de son dossier, qu'il ne contrôle pas (`%u` est remplacé par le nom du compte) |
| `ChrootDirectory /srv/radios` | pour lui, la racine `/` du serveur **est** ce dossier ; rien d'autre n'existe |
| `ForceCommand internal-sftp` | quoi qu'il demande, il obtient SFTP, et rien d'autre ; `-d` choisit le dossier de départ, `-u` le masque des droits |
| `AllowTcpForwarding no` | il ne peut pas se servir du serveur comme bastion |
| `PermitTTY no` | pas de terminal |

La dernière commande est précieuse : `sshd -T -C user=…,addr=…` affiche la configuration effective **pour ce visiteur-là**. Avec des blocs `Match`, c'est le seul moyen d'être sûr.

### Première livraison

Sur le poste Windows de l'accueil, on fabrique la clé. Sans phrase de passe, cette fois : c'est un programme qui s'en servira, et personne ne sera là pour la taper.

{{step:ch31-cle-radios}}

C'est un compromis, et il faut le compenser. Voilà pourquoi la cage est si étroite, et pourquoi la clé est posée avec le mot `restrict`, qui coupe d'avance tout ce qu'une clé peut permettre d'autre :

{{step:ch31-poser-cle}}

`sftp` sait lire ses ordres dans un fichier (`-b`). J'en profite pour glisser à la fin deux ordres malhonnêtes : se promener dans `/etc`, et rapporter `/etc/passwd`.

{{step:ch31-deposer}}

La radiographie est arrivée. Puis `cd /etc` échoue : `No such file or directory`. Ce n'est pas une interdiction, c'est mieux : dans la cage, `/etc` **n'existe pas**. Le lot s'arrête à la première erreur, et le dernier ordre n'est même pas tenté.

Et si le voleur de la clé voulait un terminal ?

{{step:ch31-pas-de-shell}}

Côté serveur, le fichier est là, lisible par les vétérinaires et par eux seuls :

{{step:ch31-recu}}

### Le piège de la cage

Celui-ci coûte une heure à tout le monde, une fois. Un collègue zélé remarque que le dossier `/srv/radios` appartient à `root` et le « corrige » :

{{step:ch31-piege}}

{{step:ch31-piege-essai}}

`Connection closed`, sans un mot d'explication pour le client. Comme toujours, c'est le journal du **serveur** qui sait :

{{step:ch31-piege-log}}

`bad ownership or modes for chroot directory`. La cage, et tous les dossiers au-dessus d'elle, doivent appartenir à `root` et n'être modifiables par personne d'autre. La raison est saine : si le prisonnier possédait sa cellule, il pourrait en refaire les murs. On rend le dossier à `root`, et l'on retient la phrase : « **la cage appartient au gardien** ».

::: summary
- Un **bastion** est la seule machine joignable de l'extérieur ; `ssh -J bastion cible` le traverse sans lui confier ni clé, ni agent.
- On ne copie jamais une clé privée sur un serveur, et l'on évite `ssh -A`.
- `~/.ssh/config` donne des surnoms : `Host`, `HostName`, `User`, `ProxyJump` ; `scp` et `sftp` les suivent aussi.
- Un bloc `Match` applique des réglages à certains visiteurs ; `sshd -T -C user=…,addr=…` montre le résultat pour l'un d'eux.
- `ForceCommand internal-sftp` et `ChrootDirectory` : un compte qui dépose des fichiers, et ne voit rien d'autre.
- Le dossier du chroot appartient à `root`, et personne d'autre n'y écrit ; sinon, `Connection closed`, et l'explication est dans `auth.log`.
- Une clé sans phrase de passe se compense : `restrict`, `from=`, et une cage.
:::

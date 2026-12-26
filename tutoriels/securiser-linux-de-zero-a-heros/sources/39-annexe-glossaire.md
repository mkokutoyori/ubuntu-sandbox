## Annexe C : le glossaire

**ACL** (*access control list*) : liste de permissions. Sur un fichier, elle complète les droits classiques ; sur un routeur, elle dit quels paquets passent.

**AIDE** (*advanced intrusion detection environment*) : il photographie les fichiers importants et signale ceux qui changent.

**AppArmor** : le contrôle du noyau qui demande *quel programme* agit, après les droits qui demandent *qui*. Chaque programme peut avoir son profil.

**auid** (*audit user id*) : l'identité posée à la connexion. Ni `sudo` ni `su` ne la changent.

**autorité de certification (AC)** : celle qui signe les certificats, et à qui les navigateurs font confiance.

**bastion** : la seule machine que l'on peut joindre de l'extérieur, et par laquelle on passe pour atteindre les autres.

**certificat** : une clé publique, un nom, et la signature d'une autorité qui garantit que les deux vont ensemble.

**chiffrement asymétrique** : deux clés, l'une ferme et l'autre ouvre. Pratique pour se présenter, lent pour les gros fichiers.

**chiffrement symétrique** : une seule clé pour fermer et ouvrir. Rapide, mais il faut la partager sans se la faire voler.

**chroot** : la cage qui fait croire à un programme que son dossier est la racine du disque.

**compte système** : compte d'un programme, pas d'une personne. Son shell est `nologin`.

**cron** : l'horloge qui lance des commandes à heure fixe.

**défense en profondeur** : empiler des protections indépendantes, pour que la chute de l'une ne suffise pas.

**empreinte** (*hash*) : un résumé de taille fixe. Un seul octet change, et l'empreinte est toute différente.

**exfiltration** : la sortie des données volées.

**force brute** : essayer tous les mots de passe, jusqu'à trouver.

**HTTPS** : HTTP dans un tunnel TLS.

**minuterie** (*timer*) : l'équivalent de `cron` chez `systemd`, avec un journal et une cage.

**moindre privilège** : ne donner à chacun que ce dont il a besoin, et rien de plus.

**noyau** (*kernel*) : le cœur du système, seul à parler au matériel. Tout programme doit passer par lui.

**PAM** (*pluggable authentication modules*) : la suite de petites règles que consultent `login`, `sshd`, `su` et `sudo` avant de laisser entrer quelqu'un.

**pare-feu** : le portier du réseau. Il lit l'adresse et la porte de chaque paquet, et décide.

**profil** (AppArmor) : la liste de ce qu'un programme a le droit de toucher. En `complain`, on note les écarts ; en `enforce`, on les refuse.

**phrase secrète** : le mot de passe d'une clé.

**polkit** : l'arbitre qui décide si un utilisateur ordinaire peut demander une action d'administrateur à un service du système, comme arrêter un démon avec `systemctl`. En cas de doute, il réclame le mot de passe d'un administrateur.

**porte** ou **port** : le numéro qui désigne un service sur une machine (22 pour SSH, 443 pour HTTPS).

**porte dérobée** (*backdoor*) : l'accès discret que l'intrus se laisse pour revenir.

**rançongiciel** : un programme qui chiffre vos données et vend la clé.

**révoquer** : rendre une clé inutilisable **avant** qu'elle ne serve à quelqu'un d'autre.

**root** : le compte numéro 0, celui à qui le noyau ne refuse rien.

**sauvegarde** : une copie que l'on a **déjà restaurée** au moins une fois. Sinon, c'est un espoir.

**service** ou **démon** : un programme qui tourne en arrière-plan et attend qu'on l'appelle.

**signature** : la preuve qu'un fichier vient bien de quelqu'un et n'a pas changé depuis.

**sudo** : « fais ceci à la place de `root` », en laissant une trace.

**SUID** : le bit qui fait tourner un programme avec les pouvoirs de son propriétaire.

**surface d'attaque** : tout ce qu'un inconnu peut toucher. Moins il y en a, mieux on dort.

**TLS** : le protocole qui chiffre et authentifie une connexion. Son ancêtre s'appelait SSL.

**TOTP** (*time-based one-time password*) : le code à six chiffres du téléphone, calculé à partir d'un secret et de l'heure.

**umask** : ce que l'on retire aux droits d'un fichier au moment de sa naissance.

**VPN** : un tunnel chiffré qui relie deux réseaux à travers un troisième, auquel on ne fait pas confiance.

**vulnérabilité** : un défaut qu'un attaquant peut utiliser. On la corrige en mettant à jour.

**zéro-jour** (*0-day*) : une vulnérabilité connue des attaquants avant de l'être de l'éditeur.

## Annexe C : le glossaire

**ACL** (*access control list*) : liste de permissions. Sur un fichier, elle complète les droits classiques ; sur un routeur, elle dit quels paquets passent.

**auid** (*audit user id*) : l'identité posée à la connexion. Ni `sudo` ni `su` ne la changent.

**autorité de certification (AC)** : celle qui signe les certificats, et à qui les navigateurs font confiance.

**certificat** : une clé publique, un nom, et la signature d'une autorité qui garantit que les deux vont ensemble.

**chiffrement asymétrique** : deux clés, l'une ferme et l'autre ouvre. Pratique pour se présenter, lent pour les gros fichiers.

**chiffrement symétrique** : une seule clé pour fermer et ouvrir. Rapide, mais il faut la partager sans se la faire voler.

**compte système** : compte d'un programme, pas d'une personne. Son shell est `nologin`.

**cron** : l'horloge qui lance des commandes à heure fixe.

**défense en profondeur** : empiler des protections indépendantes, pour que la chute de l'une ne suffise pas.

**empreinte** (*hash*) : un résumé de taille fixe. Un seul octet change, et l'empreinte est toute différente.

**exfiltration** : la sortie des données volées.

**force brute** : essayer tous les mots de passe, jusqu'à trouver.

**HTTPS** : HTTP dans un tunnel TLS.

**moindre privilège** : ne donner à chacun que ce dont il a besoin, et rien de plus.

**noyau** (*kernel*) : le cœur du système, seul à parler au matériel. Tout programme doit passer par lui.

**PAM** (*pluggable authentication modules*) : la suite de petites règles que consultent `login`, `sshd`, `su` et `sudo` avant de laisser entrer quelqu'un.

**pare-feu** : le portier du réseau. Il lit l'adresse et la porte de chaque paquet, et décide.

**phrase secrète** : le mot de passe d'une clé.

**porte** ou **port** : le numéro qui désigne un service sur une machine (22 pour SSH, 443 pour HTTPS).

**porte dérobée** (*backdoor*) : l'accès discret que l'intrus se laisse pour revenir.

**rançongiciel** : un programme qui chiffre vos données et vend la clé.

**root** : le compte numéro 0, celui à qui le noyau ne refuse rien.

**sauvegarde** : une copie que l'on a **déjà restaurée** au moins une fois. Sinon, c'est un espoir.

**service** ou **démon** : un programme qui tourne en arrière-plan et attend qu'on l'appelle.

**signature** : la preuve qu'un fichier vient bien de quelqu'un et n'a pas changé depuis.

**SUID** : le bit qui fait tourner un programme avec les pouvoirs de son propriétaire.

**sudo** : « fais ceci à la place de `root` », en laissant une trace.

**surface d'attaque** : tout ce qu'un inconnu peut toucher. Moins il y en a, mieux on dort.

**TLS** : le protocole qui chiffre et authentifie une connexion. Son ancêtre s'appelait SSL.

**umask** : ce que l'on retire aux droits d'un fichier au moment de sa naissance.

**vulnérabilité** : un défaut qu'un attaquant peut utiliser. On la corrige en mettant à jour.

**zéro-jour** (*0-day*) : une vulnérabilité connue des attaquants avant de l'être de l'éditeur.

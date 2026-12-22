# Partie 7 : Surveiller et réagir {.part}

::: part-intro
Les serrures sont posées, le cadenas est fermé. Reste la question que l'on préfère éviter : et si quelqu'un entrait quand même ? Cette dernière partie parle de ce qui se passe **pendant** et **après**. Nous apprendrons à lire les journaux et à les mettre hors de portée, nous poserons une boîte noire que même `root` ne peut pas faire taire, nous construirons des sauvegardes qu'un rançongiciel ne peut pas atteindre. Puis, un vendredi soir, le téléphone sonnera.
:::

## Lire les journaux de sécurité

Six parties durant, nous avons posé des serrures. Aucune n'est parfaite, et la question n'est pas de savoir si quelqu'un essaiera de les forcer, mais **si vous le saurez**. Selon les enquêtes publiées chaque année, il s'écoule souvent des semaines, parfois des mois, entre une intrusion et sa découverte. Presque toujours, la preuve était là depuis le premier jour, dans un fichier que personne n'avait ouvert.

Ce fichier s'appelle un **journal** (*log*). Un serveur Linux est un grand bavard : il note tout, tout le temps. Notre travail, dans ce chapitre, est d'apprendre à l'écouter.

### Fabriquons quelques traces

Un journal vide n'apprend rien. Jouons donc une petite pièce en quatre actes. Premier acte, sur `PC-PIRATE` : un robot cherche au hasard des pages que l'on trouve souvent sur les sites mal tenus, puis tente sa chance sur le port de SSH.

{{step:ch26-robot}}

La première ligne est une **boucle** : `for` prend un à un les mots de la liste, les range dans `page`, et `curl` demande la page correspondante. Le robot n'a rien trouvé (`404`, « page introuvable »), et le routeur l'a refoulé sur le port 22. Des robots comme celui-là passent sur **tous** les serveurs d'Internet, chaque jour.

Deuxième acte, à l'accueil. Le poste est resté ouvert pendant la pause, et quelqu'un en profite pour deviner des noms de comptes :

{{step:ch26-accueil}}

Troisième acte : Julien, connecté au serveur, est curieux.

{{step:ch26-julien}}

Et le dernier acte est tout ce qu'il y a de normal : Camille, elle, fait son travail.

{{step:ch26-camille}}

L'option `-t` demande un vrai terminal au serveur, sans quoi `sudo` n'aurait personne à qui demander un mot de passe. Baissez le rideau, et passons du côté des enquêteurs.

### Où sont les journaux ?

Presque tous vivent dans `/var/log` :

{{step:ch26-dossier}}

| Fichier | Ce qu'il raconte |
|---------|------------------|
| `auth.log` | qui se connecte, qui échoue, qui utilise `sudo` |
| `syslog` | la vie du système et des services |
| `kern.log`, `ufw.log` | le noyau, et les paquets refusés par le pare-feu |
| `nginx/access.log`, `nginx/error.log` | chaque visite du site, et ses erreurs |
| `wtmp`, `btmp` | les connexions réussies, et les échecs (deux fichiers binaires) |

Remarquez les droits : `auth.log` appartient à `syslog`, et seul le groupe `adm` peut le lire. C'est voulu. Un journal contient des noms, des adresses, des habitudes : il n'est pas public.

### Lire une ligne

{{step:ch26-auth}}

Au premier regard, c'est un mur de texte. En fait, toutes les lignes ont la même forme :

| Date | Machine | Programme | Message |
|------|---------|-----------|---------|
| `Dec 22 09:23:25` | `srv-tilleuls` | `sshd[63]` | `Invalid user admin from 192.168.10.20 port 49154` |

Le nombre entre crochets est le numéro du processus (`PID`). Il vaut de l'or : chaque connexion SSH a son propre processus, donc **toutes les lignes qui portent le même numéro racontent la même histoire**. Suivez par exemple celles de Camille, de `Accepted publickey` (elle entre) à `Disconnected` (elle sort), avec entre les deux son passage par `sudo`.

::: info
Vos dates et vos numéros seront évidemment différents des miens. C'est le contenu des messages qui compte.
:::

### Qui est entré ?

C'est toujours la première question. `last` lit `wtmp` et la liste des connexions, de la plus récente à la plus ancienne ; `grep` donne la version détaillée :

{{step:ch26-entrees}}

`last` montre celui qui a ouvert un terminal : l'utilisateur, l'adresse, le début, la fin. Mais il ne montre **que** cela. Les copies de fichiers faites par Camille au chapitre 25, qui n'ouvrent pas de terminal, n'y sont pas ; elles sont bien dans `auth.log`. Deux sources valent mieux qu'une.

Pour chaque ligne `Accepted`, posez-vous trois questions : **cette personne** devait-elle se connecter, **depuis cette adresse**, et **à cette heure** ? Une connexion de Camille à trois heures du matin depuis un pays où elle n'est jamais allée n'est pas un détail.

### Qui a essayé ?

`lastb` (`b` comme *bad*) est le frère de `last` pour les échecs :

{{step:ch26-refus}}

Voilà notre curieux de la pause : `admin`, `directeur`, deux comptes qui n'existent pas, essayés depuis `192.168.10.20`. Ce n'est pas Internet, c'est **le poste de l'accueil**. Les attaques ne viennent pas toujours de dehors.

::: question
Et Fail2ban ? Il n'a banni personne !
:::

Bien vu. C'est notre faute, ou plutôt notre choix : au chapitre 13, nous lui avons demandé d'ignorer tout le réseau des bureaux (`ignoreip`) pour ne jamais nous enfermer dehors. Il fait ce que nous lui avons dit. Un outil automatique n'a que l'intelligence de ses réglages, et c'est pour cela qu'un humain doit aussi regarder.

Sur un vrai serveur, vous n'auriez pas deux lignes mais dix mille. On ne les lit pas, on les **compte**. Voici la recette la plus utile de ce chapitre :

{{step:ch26-compter}}

Lisez-la de gauche à droite, comme un tapis roulant :

1. `grep -oE` ne garde que le morceau de ligne qui nous intéresse (`-o`, *only*) ;
2. `awk '{print $5}'` découpe en mots et affiche le cinquième : l'adresse ;
3. `sort` range les adresses, pour que les identiques se suivent ;
4. `uniq -c` les regroupe et les compte ;
5. `sort -rn` classe du plus grand au plus petit.

Dix mille lignes deviennent un petit classement, et le coupable est en haut. Gardez cette recette : en changeant le `grep` et le numéro du mot, elle répond à presque toutes les questions.

### Qui a voulu plus de pouvoirs ?

`sudo` note tout, les succès comme les refus :

{{step:ch26-sudo}}

La ligne de Camille est banale : elle a regardé l'état de `nginx`. Celle de Julien se lit d'un trait : le compte `julien`, dans son dossier, a voulu lire `/etc/shadow`, et `sudo` a répondu `command not allowed`. Il n'a rien obtenu, mais maintenant vous savez que c'est arrivé. Cela mérite une conversation, pas forcément une sanction : peut-être que son mot de passe circule sans qu'il le sache.

### Ce que raconte le site

Les journaux de `nginx` ont leur propre format :

{{step:ch26-site}}

Une ligne contient l'adresse du visiteur, la date, la demande (`GET /.env`), la réponse (`404`), la taille, la page d'où il vient (`-`, aucune) et le nom que donne son navigateur. Ici, `awk` montre toute sa force : `$9 == 404` ne garde que les lignes dont le neuvième mot est `404`, et `-F'"'` découpe la ligne aux guillemets plutôt qu'aux espaces, ce qui met le nom du navigateur en sixième position.

Le verdict est clair : une seule adresse a demandé six pages inexistantes, et son navigateur se nomme `Scanner/1.0`. Un vrai pirate se ferait appeler `Mozilla`, mais il ne pourrait pas cacher ses erreurs `404` : un visiteur normal clique sur des liens qui existent.

Regardez aussi **ce qu'il cherchait** : `/.env` et `/backup.zip` contiennent souvent des mots de passe, `/.git/config` révèle le code du site. Le robot vous donne gratuitement la liste des erreurs à ne pas commettre.

### Le journal de systemd

Depuis le chapitre 12, nous croisons `journalctl`. C'est une seconde porte vers les mêmes informations : `systemd-journald` les range dans une base, que l'on interroge au lieu de la parcourir :

{{step:ch26-journalctl}}

- `-u ssh` : un seul service ;
- `-n 3` : les trois dernières lignes ; `-f`, comme pour `tail`, les affiche au fil de l'eau ;
- `-p err` : seulement les erreurs et pire ; `--since today`, `--since "1 hour ago"` : une période ;
- `_COMM=sudo` : un seul programme, quel que soit le service ;
- `-g` : une recherche dans le message, comme `grep`.

Lequel choisir ? Pour une question précise sur un service, `journalctl`. Pour compter et classer, les fichiers et nos tapis roulants.

### Le rapport du matin

Soyons honnêtes : personne ne tape ces commandes chaque jour. Alors mettons nos tapis roulants bout à bout dans un script, et demandons à `cron` de nous préparer la lecture du café :

{{step:ch26-rapport}}

Le fichier de `/etc/cron.d` se lit ainsi : à la minute 0, à 7 heures, tous les jours, en tant que `root`, lancer le script et ranger le résultat dans `/root/rapport.txt`. Notre rapport tient sur un écran : dix secondes suffisent pour sentir que quelque chose cloche, à condition de connaître son allure des jours calmes. C'est la vraie compétence de ce chapitre : savoir à quoi ressemble la **normale**.

::: info
Quand les serveurs se comptent par dizaines, des logiciels font ce travail : `logwatch` pour un rapport quotidien, et les **SIEM** (Wazuh, la suite Elastic, Splunk…) pour rassembler, recouper et alerter. Ils appliquent exactement la méthode que vous venez de suivre.
:::

### Un témoin que l'on peut faire taire

Notre rapport repose sur une hypothèse fragile : que les journaux disent la vérité. Mettons-nous une minute à la place d'un pirate qui a réussi à devenir `root`. Quelle est la première chose qu'il fait ?

{{step:ch26-effacer}}

Plus une trace de Julien. Une commande, une seconde, et tout ce que nous venons d'apprendre ne sert plus à rien. L'attribut `+a` du chapitre 23 l'aurait gêné, mais `root` peut aussi l'enlever.

La seule vraie défense est que le journal **ne soit plus là** quand le pirate arrive. Chaque ligne doit partir, au moment même où elle est écrite, vers une autre machine, comme un navire qui envoie sa position au port. Nous en avons une toute trouvée : `SRV-SAUVEGARDE`.

Commençons par le port. `rsyslog`, le programme qui écrit les fichiers de `/var/log`, sait aussi recevoir :

{{step:ch26-recevoir}}

- `imtcp` et `imudp` ouvrent le port 514, celui des journaux, en TCP et en UDP ;
- le modèle (`template`) `ParMachine` fabrique le nom du fichier : un dossier par machine, un fichier par programme ;
- chaque entrée (`input`) est reliée à sa règle : les serveurs d'un côté, le routeur de l'autre.

`rsyslogd -N1` vérifie la configuration sans rien lancer, comme `sshd -t` ou `nginx -t`. Et le pare-feu n'ouvre la porte qu'aux deux machines qui ont quelque chose à envoyer.

Le navire, maintenant :

{{step:ch26-envoyer}}

`*.*` signifie « tout ». La file d'attente (`queue`) garde jusqu'à dix mille messages si `SRV-SAUVEGARDE` est arrêté, et `resumeRetryCount="-1"` demande de réessayer jusqu'à ce que cela marche. `logger` écrit une ligne dans le journal à la main : c'est parfait pour un essai.

Le routeur a lui aussi des choses à dire, puisque c'est lui qui voit passer les curieux d'Internet :

{{step:ch26-routeur}}

Rejouons deux scènes, et ouvrons le coffre :

{{step:ch26-pirate2}}

{{step:ch26-julien2}}

{{step:ch26-coffre}}

Tout est là, au même endroit : le message d'essai, la tentative de Julien, et sur la ligne du routeur (`%SEC-6-IPACCESSLOGP`) le port 22 refusé à `203.0.113.66`. Une seule machine à surveiller, et des histoires que l'on peut recouper.

Le pirate peut toujours effacer. Essayons :

{{step:ch26-effacer2}}

{{step:ch26-coffre2}}

Le journal du serveur est vide, celui du coffre est intact. Pour le faire taire, il faudrait maintenant forcer **aussi** `SRV-SAUVEGARDE`, qui n'accepte de SSH que depuis deux adresses. Et un serveur dont les journaux s'arrêtent soudain est, en soi, une alarme.

::: info
Nos journaux traversent le réseau des serveurs en clair. Entre deux machines posées dans la même armoire, c'est acceptable ; à travers Internet, ça ne l'est pas. `rsyslog` sait chiffrer ses envois avec TLS, et vous savez déjà fabriquer les certificats.
:::

### Pas trop court, pas trop long

Un journal qui grossit sans fin remplit le disque, et un disque plein arrête le serveur. `logrotate` passe chaque nuit et tourne les pages :

{{step:ch26-rotation}}

`weekly` et `rotate 4` : une page par semaine, quatre conservées, les plus vieilles compressées. Un mois, c'est court. Si l'intrusion est découverte au bout de deux mois, la preuve n'existe plus. Mais garder trop longtemps pose un autre problème : un journal contient des données personnelles. En France, la CNIL recommande une durée de six mois à un an pour les journaux de sécurité. C'est le bon réglage pour notre coffre.

::: remember
Des journaux ne se comparent que si toutes les machines ont **la même heure**. `timedatectl` indique si l'horloge est synchronisée. Sur un vrai réseau, faites pointer chaque machine, routeur compris, vers le même serveur de temps (`NTP`).
:::

### À vous de jouer

En changeant un seul mot dans nos commandes, répondez à ces deux questions :

1. Quelles adresses le pare-feu de `SRV-TILLEULS` a-t-il refusées le plus souvent ?
2. Quelles sont les pages les plus demandées du site ?

Cherchez un peu avant de lire la suite… Voici ma solution :

{{step:ch26-exercice}}

Pour la première, `ufw.log` contient `SRC=` devant chaque adresse. Pour la seconde, la page est le septième mot de `access.log`.

::: summary
- Les journaux sont dans `/var/log` : `auth.log` pour les connexions et `sudo`, `ufw.log` pour le pare-feu, `nginx/access.log` pour le site.
- Une ligne : date, machine, programme et son numéro, message. Le même numéro raconte la même histoire.
- `last` : qui est entré ; `lastb` : qui a échoué ; `grep Accepted` : le détail.
- La recette : `grep -oE … | awk '{print $N}' | sort | uniq -c | sort -rn`. On ne lit pas dix mille lignes, on les compte.
- `journalctl -u`, `-p`, `--since`, `-g` interroge le journal de systemd.
- Un journal local peut être effacé par celui qui a tout pris : **envoyez-le ailleurs**, au moment où il est écrit (`omfwd` d'un côté, `imtcp` de l'autre).
- `logrotate` tourne les pages ; gardez de six mois à un an, et des horloges à la même heure.
- Un petit rapport quotidien, lu chaque matin, vaut mieux qu'un gros logiciel que personne ne regarde.
:::

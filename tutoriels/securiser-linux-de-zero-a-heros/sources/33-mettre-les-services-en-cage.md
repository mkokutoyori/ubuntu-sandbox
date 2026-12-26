## Mettre les services en cage

Julien a écrit un petit programme. Chaque lundi, il parcourt les dossiers, repère les animaux dont le dernier soin est un vaccin, et prépare la liste des propriétaires à rappeler. Il est très fier de lui. Il demande qu'on l'installe sur le serveur.

Le programme est gentil. Mais il lit un fichier que d'autres remplissent, il tournera tout seul, la nuit, pendant des années, et un jour quelqu'un y ajoutera « juste une petite fonction ». La question à se poser n'est pas « ce programme est-il méchant ? ». C'est : **si on le retournait contre moi, jusqu'où irait-il ?**

### L'installation naïve

Voici le programme, et un service `systemd` écrit comme on en voit partout :

{{step:ch33-programme}}

Trois sections dans la vie d'une *unité* ; ici, deux suffisent. `Type=oneshot` dit que le programme fait son travail et s'arrête. `StateDirectory=rappels` demande à `systemd` de créer `/var/lib/rappels`, le dossier où il range ses affaires. `ExecStart` donne la commande.

Moka est à rappeler, tout marche. Beaucoup s'arrêteraient là.

### Une note sur dix

`systemd` sait noter la prudence d'un service, de 0 (enfermé à double tour) à 10 (aucune protection) :

{{step:ch33-note}}

`9.6 UNSAFE`, avec un petit visage effrayé. Et nous sommes en bonne compagnie : la plupart des services du serveur ont la même note. La plupart, mais pas tous : regardez `chrony`, à 3,9, ou `systemd-logind`, à 2,8. Leurs auteurs les ont déjà mis en cage. C'est exactement ce que nous allons apprendre à faire.

::: info
Cette note ne dit pas que le service est **attaqué**, ni même qu'il est fragile. Elle mesure ce qu'il pourrait faire si on en prenait le contrôle. C'est une mesure des dégâts possibles, pas du danger.
:::

### Le cobaye

Mesurons ces dégâts pour de vrai. Je fabrique un double du service, un cobaye, qui se comporte comme un programme retourné : il regarde qui il est, tente de lire les empreintes des mots de passe, de poser une tâche `cron`, de fouiller chez Camille, et d'atteindre le coffre.

{{step:ch33-cobaye}}

Tout a réussi. Sans ligne `User=`, un service tourne en **`root`** : il a lu `/etc/shadow`, posé son piège, vu les fichiers de Camille et parlé au coffre des sauvegardes. Un programme de vingt lignes qui compte des vaccins a les pleins pouvoirs sur la clinique.

### Construire la cage

Première chose : un compte à lui, sans terminal, sans dossier, qui ne sert à rien d'autre.

{{step:ch33-compte}}

Puis la cage. On n'écrit pas dans le fichier du service : `systemd` lit aussi les fichiers `.conf` d'un dossier qui porte son nom, suivi de `.d`. C'est la même idée que `sshd_config.d`, et la même raison : ne pas toucher à ce que l'on n'a pas écrit.

{{step:ch33-cage}}

`1 rappel a faire` : le programme fonctionne **toujours**. Et la note est passée de `9.6` à `1.3`. Vous remarquerez aussi que la liste appartient maintenant à `rappels` : en changeant de compte, `systemd` a donné le dossier d'état à son nouveau propriétaire.

Et pourquoi avoir effacé l'ancienne liste avant de relancer ? À cause de `UMask=0027`. Un masque ne décide que des droits d'un fichier **qu'on crée**. Or `>` ne recrée pas un fichier qui existe déjà : il le vide et garde ses droits. L'ancienne liste serait donc restée lisible par tout le monde (`-rw-r--r--`). Recréée sous le nouveau masque, elle est en `-rw-r-----` : seuls le compte et son groupe peuvent la lire.

Il y a beaucoup de lignes ; elles se rangent en quatre questions :

| Question | Directives | Effet |
|----------|------------|-------|
| **Qui est-il ?** | `User=`, `SupplementaryGroups=veto`, `NoNewPrivileges=`, `CapabilityBoundingSet=` | un compte ordinaire, membre du groupe `veto` pour lire les dossiers ; il ne pourra jamais gagner de droits, ni par un fichier SUID, ni autrement |
| **Que voit-il ?** | `ProtectSystem=strict`, `ProtectHome=`, `PrivateTmp=`, `PrivateDevices=` | tout le disque en lecture seule, sauf son dossier d'état ; `/home` vide ; un `/tmp` pour lui seul ; pas de disques, pas de caméra |
| **À qui parle-t-il ?** | `IPAddressDeny=any`, `RestrictAddressFamilies=AF_UNIX` | à personne : aucun réseau |
| **Que demande-t-il au noyau ?** | `ProtectKernel…`, `RestrictNamespaces=`, `SystemCallFilter=@system-service` | seulement les appels système dont un service ordinaire a besoin |

Aucune de ces lignes ne demande de modifier le programme. Il ne sait même pas qu'il est en cage.

### Le cobaye, deuxième essai

La même cage, autour du même cobaye :

{{step:ch33-cobaye-cage}}

Lisez les réponses. `Permission denied` sur les mots de passe : ce n'est plus `root`. `Read-only file system` sur `/etc/cron.d` : même avec les droits, le disque est en lecture seule. Rien chez Camille. Et le coffre n'est même pas cité : pas de réseau, pas de réponse. Le piège n'est pas dans la liste de `/etc/cron.d`.

Relisez maintenant le chapitre 29 en imaginant que l'intrus soit entré par un service **en cage** plutôt que par un terminal. Il n'y a plus d'histoire à raconter.

### Le piège : 203/EXEC

Julien veut continuer à modifier son programme, alors il l'a déplacé dans un dossier personnel :

{{step:ch33-piege}}

Le service refuse de démarrer, avec un numéro mystérieux : `status=203/EXEC`. Apprenez à le reconnaître : `systemd` n'a **pas pu lancer** le programme. Le fichier existe, il est exécutable, la commande marche quand on la tape à la main… Mais pour le service, `/home` est vide : c'est nous qui l'avons demandé avec `ProtectHome=yes`.

::: info
Les codes au-dessus de 200 viennent de `systemd`, pas de votre programme. Les plus fréquents : `203/EXEC` (programme introuvable ou interdit), `217/USER` (le compte n'existe pas), `200/CHDIR` (le dossier de travail n'existe pas), `226/NAMESPACE` (un chemin cité dans la cage n'existe pas).
:::

Et la solution n'est pas de retirer `ProtectHome`. Un programme de production n'a rien à faire dans un dossier personnel, que son propriétaire peut modifier à tout moment. On le remet à sa place, et l'on renvoie le cobaye chez lui :

{{step:ch33-reparer}}

### Tous les lundis

Un service se déclenche à la main, ou par une **minuterie** : une unité du même nom, en `.timer`. C'est le remplaçant moderne de `cron`.

{{step:ch33-minuterie}}

`OnCalendar` se lit presque comme une phrase : le lundi, tous les ans, tous les mois, tous les jours, à 7 h 30. `Persistent=true` rattrape un lundi manqué si le serveur était éteint. Et `list-timers` donne la date du prochain passage, ce que `cron` n'a jamais su faire.

::: question
Pourquoi ne pas l'avoir fait avec `cron`, comme au chapitre 28 ?
:::

Parce qu'une tâche `cron` n'a pas de cage. Avec une minuterie, le programme passe par `systemd`, et profite de toutes les protections que nous venons d'écrire, plus un journal à son nom.

### Et les services des autres ?

Pour un service que vous n'avez pas écrit, comme `nginx`, la méthode est la même, avec de la patience : une ou deux directives, on redémarre, on essaie **tout** ce que fait le service, on recommence. `systemd-analyze security nginx.service`, sans rien filtrer, affiche la liste complète, de la plus rentable à la moins rentable. Nous le ferons au chapitre 36.

::: summary
- La bonne question : si ce programme était retourné contre moi, **jusqu'où irait-il ?**
- Sans `User=`, un service tourne en `root`. Donnez à chacun son compte système.
- `systemd-analyze security` note de 0 à 10 les dégâts possibles.
- La cage s'écrit dans `/etc/systemd/system/nom.service.d/cage.conf`, sans toucher au programme.
- Les plus rentables : `User=`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `CapabilityBoundingSet=`, et pas de réseau si le service n'en a pas besoin.
- `StateDirectory=` crée le seul dossier où il peut écrire.
- `203/EXEC` : `systemd` n'a pas pu lancer le programme ; pensez à la cage.
- Une minuterie `.timer` remplace `cron`, avec une cage, un journal et une date de prochain passage.
:::

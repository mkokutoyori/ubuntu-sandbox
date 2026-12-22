## auditd, la boîte noire

Les journaux du chapitre précédent ont un défaut dont nous n'avons pas parlé : ils ne contiennent que ce que les programmes **veulent bien** dire. `sshd` note les connexions, `sudo` note les commandes, parce que leurs auteurs l'ont prévu. Mais quand quelqu'un ouvre `patients.csv`, qui le note ? Personne. `cat` n'écrit dans aucun journal.

Or c'est la question que l'on vous posera le jour où un dossier se retrouvera dans la nature : **qui l'a lu ?**

Un avion a le même problème, et la même solution : une boîte noire, qui enregistre tout ce qui passe par les commandes, que les pilotes y pensent ou non. Celle de Linux s'appelle `auditd`. Elle est branchée au seul endroit que personne ne peut contourner : le **noyau**. Pour ouvrir un fichier, un programme, quel qu'il soit, doit le demander au noyau. Il suffit de poser une oreille à cette porte.

<figure><img src="figures/auditd.svg" alt="Tout programme passe par le noyau, qui prévient auditd"/><figcaption>Aucun programme n'ouvre un fichier sans passer par le noyau, et c'est lui qui prévient auditd</figcaption></figure>

### Installer et poser une première oreille

{{step:ch27-installer}}

Le service tourne, mais il n'a aucune règle (`No rules`) : la boîte noire est branchée et n'enregistre presque rien. C'est à nous de dire ce qui compte. Commençons par le trésor de la clinique :

{{step:ch27-premiere}}

`auditctl` parle directement au noyau. Traduisons la phrase :

- `-w /srv/dossiers` : surveille (*watch*) ce dossier et tout ce qu'il contient ;
- `-p rwa` : préviens-moi si quelqu'un lit (`r`), écrit (`w`) ou change les droits (`a`, *attribute*) ; il existe aussi `x`, pour l'exécution ;
- `-k dossiers` : colle cette étiquette (*key*) sur ce que tu notes. Elle nous servira à retrouver nos petits.

### Qui a lu ce fichier ?

Depuis `PC-ADMIN`, Camille consulte le fichier, comme elle le fait tous les jours :

{{step:ch27-lecture}}

Allons voir la boîte noire. `ausearch` cherche par étiquette, et `-i` traduit les nombres en mots :

{{step:ch27-ausearch}}

C'est effrayant, mais c'est une seule scène, racontée par quatre témoins. On la lit de haut en bas :

| Témoin | Ce qu'il dit |
|--------|--------------|
| `PROCTITLE` | la commande tapée : `head -n 2 /srv/dossiers/patients.csv` |
| `PATH` | le fichier touché, ses droits, son propriétaire |
| `CWD` | le dossier où se trouvait la personne |
| `SYSCALL` | la demande faite au noyau, et surtout **qui** l'a faite |

Dans la dernière ligne, quatre mots suffisent presque toujours : `success=yes` (le noyau a accepté), `auid=camille` (nous y venons), `exe=/usr/bin/head` (le programme) et `key=dossiers` (notre étiquette). `sshd` et `sudo` n'ont rien vu, `head` n'a rien dit, et pourtant tout est là.

### Même les échecs

Imaginons maintenant le scénario que nous redoutons depuis le début : une faille dans le site web. Le pirate peut faire exécuter des commandes à `nginx`, avec le compte `www-data`. Jouons son rôle :

{{step:ch27-site-pirate}}

Les droits du chapitre 7 tiennent bon. Et la boîte noire ?

{{step:ch27-refus}}

`--success no` ne garde que les refus. En voici un, et il est explosif : `www-data`, le compte du serveur web, a voulu lire les dossiers des patients. Un serveur web n'a **aucune** raison de le faire. Sur un vrai serveur, cette seule ligne justifie de réveiller quelqu'un. L'échec d'un pirate est souvent votre meilleur signal d'alarme : il se produit **avant** la réussite.

### Le nom qui ne s'efface pas

Camille a le droit d'utiliser `sudo`. Si elle lit le fichier en tant que `root`, que verrons-nous ?

{{step:ch27-sudo}}

{{step:ch27-auid}}

Deux noms différents ! `uid=root` : le programme avait les pouvoirs de `root`. `auid=camille` : mais c'est Camille qui était au clavier.

L'**auid** (*audit user id*) est collé sur la personne au moment où elle se connecte, et il ne change plus : ni `sudo`, ni `su`, ni dix changements d'identité à la suite n'y peuvent rien. Tous les enfants de sa session en héritent. C'est le bracelet de l'hôpital, celui que l'on met à l'entrée. Voilà pourquoi, depuis le chapitre 8, je vous répète de ne jamais vous connecter directement en `root` : si trois personnes partagent `root`, les trois bracelets portent le même nom, et la boîte noire ne sert plus à rien.

### De vraies règles

Une règle tapée avec `auditctl` disparaît au redémarrage. Les règles durables sont des fichiers dans `/etc/audit/rules.d`, que `augenrules` rassemble et charge :

{{step:ch27-regles}}

Trois groupes, trois étiquettes, et une dernière règle un peu spéciale. Elle ne surveille pas un fichier mais une **action** : `execve` est la demande faite au noyau pour lancer un programme. `auid>=1000` désigne une vraie personne (les comptes humains commencent à 1000), `auid!=unset` écarte les services, qui n'ont pas de bracelet, et `euid=0` désigne les pouvoirs de `root`. En français : « note tout ce qu'une personne lance avec les pouvoirs de `root` ».

::: warning
Résistez à l'envie de tout surveiller. Une règle `-w / -p r` enregistrerait des milliers d'événements par seconde, ralentirait le serveur et remplirait le disque ; et dans dix millions de lignes, on ne trouve plus rien. Surveillez ce dont la modification vous ferait lever de votre chaise.
:::

### L'enquête

Un soir, quelqu'un qui a vu Camille taper son mot de passe profite de son poste resté ouvert :

{{step:ch27-intrus}}

Aucun message, rien de cassé. `lea`, un compte ordinaire, vient de recevoir tous les pouvoirs. C'est ainsi que l'on installe une **porte dérobée** (*backdoor*) : discrètement, avec les outils du système. Le lendemain matin, vous ouvrez la boîte noire :

{{step:ch27-enquete}}

L'étiquette `comptes` a donné la commande exacte, et l'étiquette `racine` a donné la personne. Heure, commande, auteur : il ne reste qu'à demander à Camille ce qu'elle faisait hier soir, puis à refermer la porte.

{{step:ch27-reparer}}

::: question
Et si Camille répond qu'elle n'y est pour rien ?
:::

Alors croyez-la, et cherchez plus loin. La boîte noire prouve que la commande venait de **la session** de Camille, pas de ses doigts. L'adresse d'origine est dans `auth.log`, l'heure se compare aux horaires de la clinique. C'est une piste, pas un verdict. Les tribunaux le savent, et vous devez le savoir aussi.

### Prendre de la hauteur

`ausearch` cherche une aiguille. `aureport`, lui, mesure la botte de foin :

{{step:ch27-rapports}}

Combien d'événements par étiquette, par programme, et la liste des connexions. Lancé avec notre rapport du matin, il donne l'allure générale en dix lignes. Un programme inconnu dans la liste, une étiquette qui passe de six à six cents : c'est là qu'il faut creuser avec `ausearch`.

### Deux ceintures

Première ceinture : envoyer la boîte noire dans le coffre, comme les autres journaux. `auditd` a un petit greffon qui recopie tout vers `rsyslog`, et `rsyslog`, depuis le chapitre précédent, envoie tout à `SRV-SAUVEGARDE` :

{{step:ch27-copier}}

{{step:ch27-site-pirate2}}

{{step:ch27-coffre}}

La tentative du faux `www-data` est déjà dans le coffre.

Seconde ceinture : empêcher `root` lui-même d'éteindre les oreilles. La directive `-e 2` rend les règles **définitives** :

{{step:ch27-verrou}}

`enabled 2`, et `auditctl -D` (*delete*, tout effacer) est refusé, alors que nous sommes `root`. La seule façon de changer une règle est de modifier les fichiers **puis de redémarrer** le serveur, et un serveur qui redémarre sans raison, cela se remarque. Le fichier s'appelle `99-verrou.rules` pour être lu en dernier : une fois le verrou tourné, aucune règle ne passe plus.

::: remember
Ne posez le verrou qu'à la fin, quand vos règles vous conviennent. Pendant la mise au point, il vous obligerait à redémarrer à chaque essai.
:::

### Le bilan

{{step:ch27-bilan}}

Le service démarre avec le serveur, dix règles sont actives et verrouillées, le journal n'est lisible que par `root` et le groupe `adm`, et une copie part au fur et à mesure.

Nous savons maintenant empêcher, et nous savons voir. Il reste un dernier cas, celui où tout a échoué : le disque qui brûle, le rançongiciel qui chiffre tout, le `rm` malheureux un vendredi à 18 heures. Ce jour-là, une seule chose compte : la sauvegarde.

::: summary
- `auditd` enregistre ce que voit le **noyau** : aucun programme ne peut l'éviter.
- Surveiller un fichier : `-w chemin -p rwxa -k etiquette`. Surveiller une action : `-a always,exit -S execve …`.
- `auditctl` agit tout de suite ; `/etc/audit/rules.d` et `augenrules --load` rendent les règles durables.
- `ausearch -k etiquette -i` retrouve un événement ; `--success no` ne montre que les refus ; `aureport` résume.
- L'**auid** est l'identité de la connexion : il survit à `sudo` et à `su`. Encore une raison de ne jamais se connecter en `root`.
- Une lecture refusée au compte `www-data` est un signal d'alarme.
- `active = yes` dans `/etc/audit/plugins.d/syslog.conf` envoie la boîte noire dans le coffre ; `-e 2` la verrouille jusqu'au prochain redémarrage.
- Peu de règles, bien choisies. La boîte noire donne une piste, pas un coupable.
:::

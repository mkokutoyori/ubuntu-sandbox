## sudo, ou l'art de prêter ses clés

Jusqu'ici, nous avons presque tout fait en `root`. C'est pratique : `root` a tous les droits, rien ne lui résiste, aucune commande ne lui répond `Permission denied`. Et c'est précisément le problème.

Travailler en permanence en `root`, c'est comme se promener toute la journée avec le passe-partout de l'immeuble, le chéquier de l'entreprise et les codes de l'alarme dans la poche. Au moindre faux pas, à la moindre faute de frappe, c'est la catastrophe. Et si quelqu'un vous vole votre poche, il a tout.

Dans ce chapitre, nous allons découvrir **sudo**, l'outil qui permet de travailler en simple utilisateur et de n'emprunter les pouvoirs de `root` que le temps d'une commande, pour les commandes qui en ont vraiment besoin. Nous allons aussi voir comment en prêter **une partie** seulement à d'autres personnes : c'est le principe du moindre privilège, version administrateur.

### Le problème avec root

Il y a trois raisons de ne pas travailler en `root`.

**Les erreurs.** Une commande tapée en simple utilisateur qui se trompe de dossier ne peut abîmer que vos propres fichiers. La même commande en `root` peut détruire le système entier. Le célèbre `rm -rf /` (« supprime tout, récursivement, à partir de la racine ») est inoffensif pour un utilisateur ordinaire, qui ne peut rien effacer hors de chez lui ; il est fatal pour `root`.

**Le partage.** À la clinique, Camille et vous administrez le serveur. Si vous vous connectez tous les deux en `root`, avec le même mot de passe, comment savoir après coup qui a fait quoi ? Et le jour où l'un de vous quitte la clinique, il faut changer le mot de passe de `root` et le communiquer à tous les autres. Un mot de passe partagé, c'est un mot de passe que plus personne ne contrôle.

**La traçabilité.** Les journaux enregistrent « `root` a modifié la configuration du pare-feu ». Oui, mais **qui** était `root` à ce moment-là ?

`sudo` règle les trois problèmes d'un coup.

### Le principe de sudo

`sudo` (*superuser do*, « fais-le en tant que super-utilisateur ») exécute **une** commande avec les droits de `root`, puis rend la main. Pour l'utiliser, on tape simplement `sudo` devant la commande. `sudo` demande alors le mot de passe… de la personne qui tape la commande, **pas** celui de `root`. Il vérifie dans sa configuration que cette personne a bien le droit de faire ça, puis il exécute la commande et il **note** tout dans le journal.

Voyons-le à l'œuvre. Connectons-nous en Camille, puis essayons de lire le fichier des mots de passe chiffrés, d'abord sans, puis avec `sudo` (le `-S` permet ici de lui donner le mot de passe sans le taper au clavier, ne l'utilisez pas dans la vraie vie) :

```console
camille@srv-tilleuls:~$ head -n 1 /etc/shadow
head: cannot open '/etc/shadow' for reading: Permission denied
camille@srv-tilleuls:~$ echo Camille2024 | sudo -S head -n 1 /etc/shadow
root:$6$0X5h/8kAyEOUSHon$JK5vwXN3JmMc9aWQV4ZqSOXImVLjmRUJCEDkz.Jv0CC.A0ZANrJy3EV/WdIOGeqK0hhTGSjx4rzSCpdRln2ET1:20806:0:99999:7:::
```

Sans `sudo`, Camille se fait refuser l'accès, comme au chapitre 3. Avec `sudo`, la commande s'exécute en `root` : elle voit la ligne de `root` dans `/etc/shadow`. Et c'est bien **son** mot de passe à elle que nous avons donné à `sudo`, pas celui de `root`. Sur un vrai terminal, `sudo` vous le demande par une petite invite, `[sudo] password for camille:`, et n'affiche rien pendant que vous tapez (pas même des étoiles : c'est normal).

::: info
`sudo` retient votre mot de passe pendant quinze minutes : si vous tapez plusieurs commandes `sudo` à la suite, il ne vous le redemandera pas à chaque fois. Pratique, mais ne laissez pas votre terminal ouvert pendant votre pause café !
:::

Et Julien, qui n'est pas dans le groupe `sudo` ?

```console
julien@srv-tilleuls:~$ echo Velo-Orange-Mardi-Parapluie | sudo -S head -n 1 /etc/shadow
julien is not in the sudoers file.  This incident will be reported.
```

`julien is not in the sudoers file. This incident will be reported.` (« julien ne figure pas dans le fichier sudoers. Cet incident sera signalé. ») Ce n'est pas une menace en l'air : la tentative est bel et bien enregistrée dans le journal des connexions, `/var/log/auth.log`. Allons voir :

```console
root@srv-tilleuls:/srv/dossiers# grep 'COMMAND=' /var/log/auth.log | tail -n 2
Dec 19 07:48:28 srv-tilleuls sudo:  camille : TTY=pts/0 ; PWD=/home/camille ; USER=root ; COMMAND=/usr/bin/head -n 1 /etc/shadow
Dec 19 07:48:28 srv-tilleuls sudo:   julien : user NOT in sudoers ; TTY=pts/0 ; PWD=/home/julien ; USER=root ; COMMAND=/usr/bin/head -n 1 /etc/shadow
```

Tout y est : l'utilisateur, le terminal, le dossier où il se trouvait, l'identité demandée et la commande exacte. Les commandes réussies de Camille sont notées de la même façon. Voilà la **traçabilité** que `root` partagé ne permettait pas.

### Le fichier sudoers

Qui a le droit d'utiliser `sudo`, et pour faire quoi ? C'est le fichier `/etc/sudoers` qui le dit. Il est en lecture seule, même pour `root` (`440`), et seul `root` peut le lire : Camille passe donc par `sudo` pour le consulter. Regardons-le sans ses commentaires :

```console
camille@srv-tilleuls:~$ sudo grep -Ev '^#|^$' /etc/sudoers
Defaults	env_reset
Defaults	mail_badpass
Defaults	secure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin"
Defaults	use_pty
root	ALL=(ALL:ALL) ALL
%admin ALL=(ALL) ALL
%sudo	ALL=(ALL:ALL) ALL
@includedir /etc/sudoers.d
```

Chaque règle se lit ainsi :

```text
qui    où=(en tant que qui:en tant que quel groupe)    quoi
%sudo  ALL=(ALL:ALL)                                   ALL
```

- `%sudo` : le `%` désigne un **groupe** ; ici, tous les membres du groupe `sudo` ;
- `ALL=` : sur toutes les machines (un même fichier peut servir à plusieurs serveurs ; nous n'utiliserons jamais autre chose que `ALL`) ;
- `(ALL:ALL)` : en tant que n'importe quel utilisateur et n'importe quel groupe ;
- `ALL` : n'importe quelle commande.

Autrement dit : les membres du groupe `sudo` peuvent tout faire. C'est pour cela qu'au chapitre 4, nous avons regardé qui était membre de ce groupe : être dans `sudo`, c'est être `root`. La règle de `root` dit la même chose pour `root` lui-même, et celle de `%admin` est un héritage des anciennes versions d'Ubuntu : le groupe `admin` n'existe plus sur un système récent, elle ne sert donc à personne.

Les quatre lignes `Defaults` règlent le comportement de `sudo` pour tout le monde. `env_reset` repart d'un environnement propre au lieu d'hériter des variables de la personne qui tape la commande ; `mail_badpass` prévient l'administrateur par courrier quand quelqu'un se trompe de mot de passe ; `secure_path` fixe la liste des dossiers où `sudo` cherche les commandes, pour qu'un utilisateur ne puisse pas glisser un faux `ls` dans un dossier à lui ; `use_pty` fait tourner la commande dans un terminal à part, ce qui empêche un programme lancé en `root` d'écrire dans le terminal de l'utilisateur une fois la commande terminée.

La dernière ligne, `@includedir /etc/sudoers.d`, dit à `sudo` de lire aussi tous les fichiers du dossier `/etc/sudoers.d`. C'est là que nous allons ajouter nos propres règles, plutôt que de modifier le fichier principal : chaque règle dans son petit fichier, facile à relire et à supprimer.

::: error
Une erreur de syntaxe dans un fichier sudoers **désactive `sudo` pour tout le monde**. Si vous n'avez pas d'autre moyen de devenir `root`, vous êtes enfermé dehors. C'est pourquoi on ne modifie **jamais** ces fichiers avec un éditeur ordinaire, mais avec `visudo`, qui vérifie la syntaxe avant d'enregistrer. Et après toute modification faite autrement, on lance **toujours** `visudo -c` (*check*), qui vérifie tous les fichiers.
:::

### Prêter une partie des clés

Voici un cas typique. Julien, l'assistant, est souvent le premier arrivé le matin. Quand le site de la clinique ne répond plus, il aimerait pouvoir redémarrer le serveur web sans attendre que Camille arrive. Faut-il pour autant le mettre dans le groupe `sudo` et lui donner tous les pouvoirs ? Certainement pas ! On va lui donner le droit de faire **exactement** ça, et rien d'autre.

Créons pour cela un fichier `/etc/sudoers.d/julien-web`. Une règle `sudo` doit nommer les commandes par leur **chemin complet** ; trouvons d'abord celui de `systemctl` avec la commande `which` :

```console
root@srv-tilleuls:/srv/dossiers# which systemctl
/usr/bin/systemctl
```

Écrivons la règle : Julien, sur toutes les machines, en tant que `root`, peut lancer `systemctl restart nginx` et `systemctl status nginx`, et rien d'autre. On fixe les droits du fichier à `440` (lecture seule pour `root` et son groupe), comme l'exige `sudo`, puis on vérifie la syntaxe avec `visudo -c` :

```console
root@srv-tilleuls:/srv/dossiers# echo 'julien ALL=(root) /usr/bin/systemctl restart nginx, /usr/bin/systemctl status nginx' > /etc/sudoers.d/julien-web
root@srv-tilleuls:/srv/dossiers# chmod 440 /etc/sudoers.d/julien-web
root@srv-tilleuls:/srv/dossiers# visudo -c
/etc/sudoers: parsed OK
/etc/sudoers.d/README: parsed OK
/etc/sudoers.d/julien-web: parsed OK
```

`parsed OK` pour chaque fichier, y compris le `README` qu'Ubuntu dépose dans `/etc/sudoers.d` (il ne contient que des commentaires, mais `sudo` le lit comme les autres) : la syntaxe est correcte. Voyons ce que Julien peut faire maintenant. La commande `sudo -l` (*list*) affiche les droits `sudo` de l'utilisateur qui la tape :

```console
julien@srv-tilleuls:~$ echo Velo-Orange-Mardi-Parapluie | sudo -S -l
Matching Defaults entries for julien on srv-tilleuls:
    env_reset, mail_badpass,
    secure_path=/usr/local/sbin\:/usr/local/bin\:/usr/sbin\:/usr/bin\:/sbin\:/bin\:/snap/bin,
    use_pty

User julien may run the following commands on srv-tilleuls:
    (root) /usr/bin/systemctl restart nginx, /usr/bin/systemctl status nginx
```

La réponse a deux parties : les réglages `Defaults` qui s'appliquent à Julien (ceux du fichier principal, que `sudo` réaffiche à sa façon, les `:` précédés d'une barre oblique), puis la liste de ce qu'il a le droit de lancer : nos deux commandes, et rien d'autre. Et essayons :

```console
julien@srv-tilleuls:~$ echo Velo-Orange-Mardi-Parapluie | sudo -S systemctl restart nginx
julien@srv-tilleuls:~$ echo Velo-Orange-Mardi-Parapluie | sudo -S head -n 1 /etc/shadow
Sorry, user julien is not allowed to execute '/usr/bin/head -n 1 /etc/shadow' as root on srv-tilleuls.
julien@srv-tilleuls:~$ echo Velo-Orange-Mardi-Parapluie | sudo -S systemctl stop nginx
Sorry, user julien is not allowed to execute '/usr/bin/systemctl stop nginx' as root on srv-tilleuls.
```

Julien peut redémarrer le serveur web… et **seulement** ça : quand il essaie de lire `/etc/shadow`, `sudo` refuse (`Sorry, user julien is not allowed to execute…`), et la tentative est journalisée. Il n'a même pas le droit d'**arrêter** nginx, car `systemctl stop nginx` n'est pas dans la liste.

::: warning
Méfiez-vous des commandes que vous prêtez : certaines permettent de devenir `root` « par la bande ». Donner à quelqu'un le droit de lancer `sudo vim`, `sudo less` ou `sudo find`, c'est lui donner `root` : depuis ces programmes, on peut lancer un shell, qui tournera en `root`. Même chose pour `sudo bash`, évidemment, ou pour un script que l'utilisateur peut modifier. Ne prêtez que des commandes **précises**, avec leurs arguments, comme nous l'avons fait pour Julien.
:::

### Écrire dans un fichier avec sudo

Un dernier piège classique, que je vous avais promis au chapitre 3. Camille veut ajouter le serveur de sauvegarde au fichier `/etc/hosts`, qui appartient à `root`. Elle tape donc, très logiquement :

```console
camille@srv-tilleuls:~$ sudo echo "192.168.20.20 srv-sauvegarde" >> /etc/hosts
bash: /etc/hosts: Permission denied
```

Et ça ne marche pas : `Permission denied`. Pourquoi ? Parce que la redirection `>>` est faite par **son** shell, qui tourne avec **ses** droits, avant même que `sudo` ne démarre. `sudo` n'exécute que `echo`, en `root`, ce qui ne sert à rien.

La solution, c'est `tee`, qui écrit lui-même dans le fichier, et qu'on peut donc lancer avec `sudo` :

```console
camille@srv-tilleuls:~$ echo "192.168.20.20 srv-sauvegarde" | sudo tee -a /etc/hosts > /dev/null
camille@srv-tilleuls:~$ tail -n 1 /etc/hosts
192.168.20.20 srv-sauvegarde
```

`tee -a` ajoute à la fin du fichier (comme `>>`) ; sans `-a`, il remplace le contenu (comme `>`). Remarquez que Camille n'a pas eu à retaper son mot de passe : elle l'a donné à `sudo` quelques minutes plus tôt, et `sudo` s'en souvient pendant quinze minutes. Le `> /dev/null` final jette ce que `tee` affiche à l'écran, pour ne pas encombrer le terminal.

### Et root, dans tout ça ?

Maintenant que Camille et vous pouvez tout faire avec `sudo`, a-t-on encore besoin de se connecter directement en `root` ? Non. Sur Ubuntu, le compte `root` n'a d'ailleurs **aucun mot de passe** par défaut : il est verrouillé dès l'installation, et l'on passe toujours par `sudo`. C'est le neveu du docteur Roussel qui lui a donné le mot de passe `tilleuls`, « pour que ce soit plus simple ».

Nous allons donc, dans le TP de fin de partie, verrouiller à nouveau le mot de passe de `root`. Mais attention : **pas avant** d'avoir vérifié qu'au moins un compte peut faire `sudo`, sans quoi plus personne ne pourrait administrer la machine !

::: remember
On travaille en utilisateur ordinaire, et on n'emprunte les pouvoirs de `root` qu'avec `sudo`, commande par commande. Chacun utilise **son** mot de passe, et tout est **journalisé**.
:::

::: summary
- `sudo commande` exécute une commande en `root` après avoir demandé le mot de passe de **l'utilisateur** ; refus et réussites sont notés dans `/var/log/auth.log`.
- Les règles sont dans `/etc/sudoers` et dans les fichiers de `/etc/sudoers.d` : `qui où=(en tant que) quoi`. Le `%` désigne un groupe.
- Sous Ubuntu, les membres du groupe `sudo` ont tous les pouvoirs : en faire partie, c'est être `root`.
- On peut prêter des commandes **précises**, avec leurs arguments et leur chemin complet ; on évite celles qui permettent d'ouvrir un shell.
- On vérifie toujours la syntaxe avec `visudo -c` : une erreur désactive `sudo` pour tout le monde.
- `sudo -l` liste ce qu'on a le droit de faire ; `sudo tee` remplace la redirection `>` qui ne passe pas `sudo`.
:::

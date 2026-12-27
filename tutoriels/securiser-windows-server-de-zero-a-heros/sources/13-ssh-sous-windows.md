## SSH sous Windows

Le Bureau à distance affiche un écran entier pour, bien souvent, taper une seule commande. Les administrateurs Linux ont depuis toujours un outil plus léger : **SSH** (*Secure Shell*), qui ouvre une ligne de commande chiffrée sur une machine distante. Depuis Windows Server 2019, Microsoft le livre avec le système, et c'est le même **OpenSSH** que sous Linux.

Dans ce chapitre, nous allons l'installer, nous y connecter, puis faire ce que le Bureau à distance ne permet pas facilement : **supprimer le mot de passe**. À la fin, le pirate pourra connaître tous les mots de passe du cabinet, il n'entrera pas par là.

### Installer le serveur

OpenSSH fait partie des *capacités* de Windows : des morceaux facultatifs que l'on ajoute au besoin. Demandons où nous en sommes, avec `-Online` pour désigner le Windows en marche :

{{step:ch13-capacite}}

Le **client** est là, le **serveur** non. C'est une bonne chose : ce qui n'est pas installé ne s'attaque pas. Ajoutons-le :

{{step:ch13-installer}}

L'installation crée un service, `sshd` (le *d* final vient de *daemon*, le mot d'Unix pour « service »). Mais elle ne le démarre pas :

{{step:ch13-demarrer}}

::: warning
`Start-Service` démarre le service **maintenant** ; `Set-Service -StartupType Automatic` le démarrera **à chaque allumage**. Oubliez le second, et votre accès disparaîtra au prochain redémarrage du serveur, en général un dimanche soir.
:::

L'installation a aussi ouvert le pare-feu :

{{step:ch13-regle}}

Le port de SSH est le **22**. La règle ne précise aucune adresse : tout le monde peut frapper. Nous y reviendrons.

### À qui parlons-nous ?

Vous vous rappelez le chapitre 8 : ce qui traverse le réseau peut être intercepté. Avant de donner un mot de passe à un serveur, il faut donc être sûr que c'est le bon. Pour cela, chaque serveur SSH fabrique à son premier démarrage une **clé d'hôte**, sa carte d'identité. Elle est longue ; on en compare un résumé, l'**empreinte**. Lisons-la sur la console du serveur, là où personne ne peut nous mentir :

{{step:ch13-empreinte}}

Notez cette empreinte, puis passez sur `PC-ADMIN`. La commande s'écrit `ssh utilisateur@machine` :

{{step:ch13-premiere-connexion}}

SSH ne connaît pas encore ce serveur, et il nous demande si l'empreinte est la bonne. Comparez-la avec celle de la console. Elles sont identiques ? Alors, et alors seulement, on répond `yes`. Le mot de passe, lui, ne s'affiche pas quand on le tape.

::: warning
Presque tout le monde répond `yes` sans regarder. C'est pourtant la seule question qui vous protège d'un pirate placé entre vous et le serveur. Si l'empreinte ne correspond pas, on répond `no` et on cherche pourquoi.
:::

Nous voilà dans l'invite de commandes `cmd` du serveur. Regardons qui nous sommes, puis repartons (`findstr` est le `Select-String` de `cmd` : il ne garde que les lignes qui contiennent un mot) :

{{step:ch13-ou-suis-je}}

Niveau d'intégrité **High** ! Au chapitre 11, par le Bureau à distance, le même `adm-tech` arrivait en **Medium**, avec un jeton filtré par l'UAC. Par SSH, il n'y a pas de bureau, donc personne pour cliquer sur « Oui » : un administrateur reçoit tout de suite son jeton complet. Raison de plus pour bien garder cette porte.

L'empreinte acceptée est rangée dans le profil, dans le fichier `known_hosts` :

{{step:ch13-known-hosts}}

La question ne sera plus posée pour ce serveur. Et si un jour sa clé change, SSH refusera de se connecter avec un avertissement en lettres capitales. Il peut y avoir une bonne raison, comme un serveur réinstallé. Vérifiez-la avant d'effacer quoi que ce soit.

### Une clé à la place du mot de passe

Un mot de passe a un défaut que rien ne corrige : pour prouver qu'on le connaît, il faut le donner. Et on peut le deviner, le voler ou le réutiliser ailleurs.

SSH propose mieux : une **paire de clés**. La clé **publique** est un cadenas ouvert, que vous pouvez distribuer à tous les serveurs. La clé **privée** ouvre ce cadenas, et ne quitte jamais votre poste. À la connexion, le serveur envoie un défi que seule la clé privée sait relever : vous prouvez que vous l'avez **sans jamais la montrer**.

Fabriquons la nôtre sur `PC-ADMIN`. `ed25519` est le nom d'un type de clé moderne, court et solide. À la première question, appuyez sur Entrée pour garder l'emplacement proposé ; aux deux suivantes, tapez `Mon-vieux-trousseau-rouille` :

{{step:ch13-creer-cle}}

::: question
Une phrase secrète ? Je croyais qu'on supprimait le mot de passe !
:::

Elle ne part jamais sur le réseau. Elle chiffre la clé privée **sur votre disque** : si on vous vole votre portable, le voleur a un fichier dont il ne peut rien faire. Il faudrait désormais vous voler deux choses, le fichier et la phrase.

{{step:ch13-cle-publique}}

Le fichier sans extension est la clé privée : on ne la copie pas, on ne l'envoie pas, on ne la montre pas. Le fichier `.pub` est la clé publique. C'est lui que nous allons porter sur le serveur, avec `scp`, la commande de copie de SSH :

{{step:ch13-copier-cle}}

### Où poser la clé publique ?

Regardons la configuration du serveur, `sshd_config`. `Select-String "^[^#]"` ne garde que les lignes qui ne commencent pas par un `#`, donc sans les commentaires :

{{step:ch13-config}}

D'ordinaire, chaque utilisateur range ses clés autorisées dans `.ssh\authorized_keys`, dans son propre profil. Mais lisez les deux dernières lignes : pour les membres du groupe **administrators**, le fichier est ailleurs, et il est commun à tous. C'est **la** surprise de SSH sous Windows : un administrateur qui pose sa clé dans son profil, comme sous Linux, ne comprend pas pourquoi elle est ignorée.

::: info
Pourquoi cette différence ? Un programme malveillant lancé sans élévation peut écrire dans votre profil. S'il pouvait y ajouter sa propre clé, il lui suffirait de revenir par SSH pour obtenir un jeton complet. Le dossier `C:\ProgramData\ssh`, lui, n'est modifiable que par un vrai administrateur.
:::

Posons donc notre clé au bon endroit :

{{step:ch13-poser-cle}}

Tout utilisateur connecté (`Authenticated Users`) peut lire ce fichier. Ce n'est pas une faille, puisqu'une clé publique n'est pas un secret. Mais inutile de révéler qui administre le serveur, et Microsoft recommande de réserver ce fichier aux administrateurs et au système. Avec les options du chapitre 7 :

{{step:ch13-reparer-acl}}

::: warning
Si un compte ordinaire avait le droit d'**écrire** dans ce fichier, il pourrait s'y ajouter et devenir administrateur. `sshd` le vérifie lui-même : dans ce cas, il ignore le fichier entier et note `Bad permissions` dans son journal. Pensez-y si une clé « ne marche pas ».
:::

Essayons. Quand on ajoute une commande après l'adresse, SSH l'exécute et rend la main :

{{step:ch13-entrer-par-cle}}

SSH a demandé la phrase de **notre clé**, sur notre poste, et plus le mot de passe du serveur.

### L'agent : taper la phrase une seule fois

Taper cette phrase à chaque commande serait vite pénible, et l'on finirait par s'en passer. L'**agent SSH** garde la clé déverrouillée pour nous. C'est un service, désactivé au départ. Changer un service est un geste d'administrateur, même sur notre propre poste : il nous faut une console élevée, comme au chapitre 9. Le compte de travail de `PC-ADMIN` n'est pas administrateur, et c'est très bien ainsi : l'UAC nous demande donc un compte qui l'est. C'est `Administrator`, avec le mot de passe `Arpege2020`. On referme la console aussitôt :

{{step:ch13-agent}}

::: question
Attendez, `Arpege2020` ? On ne l'avait pas changé, celui-là ?
:::

Sur le **serveur**, oui. Chaque machine a son propre compte `Administrator`, avec son propre mot de passe, et personne n'a pensé aux postes. C'est très courant, et très dangereux : un seul poste volé livre le mot de passe de tous les autres. Prenez-en note, nous réglerons cela avec Active Directory. En attendant, confions la clé à l'agent, en tapant la phrase une dernière fois :

{{step:ch13-ssh-add}}

{{step:ch13-sans-rien-taper}}

Plus rien à taper, et pourtant aucun mot de passe n'a circulé.

### Fermer la porte aux mots de passe

Pour l'instant, la clé est seulement **possible** : le pirate peut toujours essayer des mots de passe. Changeons trois réglages de `sshd_config`, après en avoir gardé une copie :

| Réglage | Effet |
|---------|-------|
| `PasswordAuthentication no` | plus aucun mot de passe : une clé, ou rien |
| `MaxAuthTries 3` | trois essais par connexion au lieu de six |
| `AllowGroups administrators` | seuls les membres de ce groupe peuvent se connecter |

Dans le fichier d'origine, les réglages par défaut sont écrits en commentaire. `-replace` les remplace par les nôtres, et `` `n `` insère un retour à la ligne :

{{step:ch13-durcir}}

::: warning
Pourquoi ne pas simplement ajouter nos lignes à la fin ? Parce que le fichier se termine par `Match Group administrators` : tout ce qui suit ne vaut que **pour ce groupe**. Un `PasswordAuthentication no` posé là laisserait les mots de passe ouverts à tous les autres comptes, sans le moindre message d'erreur. Les réglages généraux vont **avant** le premier `Match`.
:::

Une faute de frappe dans ce fichier, et `sshd` ne redémarre plus. L'option `-t` vérifie la configuration sans rien toucher ; pas de réponse, pas d'erreur :

{{step:ch13-verifier}}

Avant de crier victoire, le réflexe de tout administrateur : vérifier qu'il peut **encore entrer**, et garder sa console ouverte sur le serveur tant que l'essai n'a pas réussi.

{{step:ch13-toujours-dedans}}

### Retour chez le pirate

{{step:ch13-pirate}}

`Permission denied (publickey)` : entre parenthèses, le serveur donne ce qu'il accepte, une clé et rien d'autre. Le pirate n'a même pas été invité à taper un mot de passe. Il n'y a plus rien à deviner, et plus de compte à verrouiller en boucle comme au chapitre précédent.

SSH tient son propre journal, `OpenSSH/Operational` :

{{step:ch13-journal}}

La réponse faite au pirate est la même pour Marie et pour `adm-tech` ; la vraie raison n'est écrite que dans le journal. C'est voulu : on n'explique pas à un inconnu pourquoi il n'entre pas.

Reste qu'il **atteint** toujours le service. Même remède qu'au chapitre 12 :

{{step:ch13-bloquer}}

{{step:ch13-pirate-dehors}}

### Arriver dans PowerShell

Dernier confort : SSH ouvre `cmd`, alors que nous travaillons en PowerShell. Le programme lancé à la connexion se choisit dans le registre, avec la valeur `DefaultShell` :

{{step:ch13-shell}}

Pas besoin de redémarrer le service :

{{step:ch13-powershell-distant}}

Nous administrons maintenant le serveur en PowerShell, depuis notre poste, sans mot de passe sur le réseau. PowerShell possède aussi son propre accès distant, capable de parler à dix serveurs à la fois : c'est le sujet du prochain chapitre.

### À vous de jouer

**Une lettre et tout s'arrête.** Un collègue veut interdire les comptes sans mot de passe. Il ajoute une ligne en tête de `sshd_config`, et vous laisse la main avant de redémarrer le service. Voici ce que dit la vérification :

{{step:ch13-exo-faute}}

Que se passerait-il si vous redémarriez maintenant ? Pourquoi `sshd` tourne-t-il encore malgré l'erreur ? Corrigez le fichier, vérifiez-le, puis redémarrez, dans cet ordre.

### Correction

**Une lettre et tout s'arrête.** `sshd` lit son fichier **au démarrage**, et une seule fois. Celui qui tourne a lu l'ancienne version ; il ignore tout de la nouvelle. Un redémarrage l'aurait arrêté pour de bon, puisqu'il refuse un mot qu'il ne connaît pas. Sur un serveur que vous n'administrez que par SSH, la porte se serait refermée derrière vous, et elle n'a pas de poignée à l'extérieur.

Le mot juste prend un **s** : `PermitEmptyPasswords`.

{{step:ch13-exo-corriger}}

`-t` ne dit plus rien, donc tout va bien. Le redémarrage passe, et nous avons toujours notre clé pour entrer :

{{step:ch13-exo-entrer}}

Avez-vous pensé à recopier la sauvegarde `sshd_config.avant` ? C'était le piège. Elle date d'**avant** notre durcissement : elle aurait réparé la faute, et rouvert les mots de passe au passage. Une sauvegarde rend tout, y compris ce que l'on ne voulait plus.

Nous gardons cette ligne, sans nous raconter d'histoires : `no` est déjà la valeur par défaut de `sshd`. Elle écrit noir sur blanc ce que le serveur faisait déjà, et ne protège rien de plus. Tout ce travail pour une ligne inutile, avec une faute dedans : votre collègue est vraiment très fort.

::: summary
- Le serveur OpenSSH est une **capacité** : `Add-WindowsCapability`, puis `Start-Service` **et** démarrage `Automatic`.
- À la première connexion, on compare l'**empreinte** affichée avec celle de la console avant de répondre `yes`.
- Un administrateur obtient par SSH un **jeton complet**, sans passer par l'UAC.
- La clé **privée** reste sur le poste, protégée par une phrase ; la clé **publique** va sur le serveur. L'**agent** évite de retaper la phrase.
- Pour les administrateurs, les clés vont dans `C:\ProgramData\ssh\administrators_authorized_keys`, modifiable par eux seuls et par le système.
- `PasswordAuthentication no` et `AllowGroups` se placent **avant** le premier `Match` ; `sshd -t` vérifie le fichier avant le redémarrage, et l'on garde une session ouverte tant qu'on n'a pas testé.
- Le port 22, comme le 3389, ne s'ouvre pas à Internet.
:::

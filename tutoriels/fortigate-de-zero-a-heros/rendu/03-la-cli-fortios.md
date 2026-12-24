## Parler à FortiOS : la CLI

Un FortiGate se pilote de deux façons : par une **interface web** (la GUI, accessible en HTTPS) et par une **ligne de commande** (la CLI, accessible en console, SSH ou Telnet). Les débutants commencent presque toujours par la GUI, et je les comprends : on clique, ça marche. Mais ce cours choisit la CLI, pour trois raisons.

1. **La CLI montre tout.** Un menu de la GUI cache des dizaines d'options ; la CLI les affiche toutes, avec leur valeur exacte.
2. **La CLI se copie.** Une configuration tapée peut être relue, envoyée par courriel, comparée à une autre, rejouée sur un autre boîtier. Un clic, non.
3. **La CLI est la langue maternelle de FortiOS.** Tout ce que fait la GUI, elle le traduit en commandes CLI. Qui parle la CLI comprend la GUI ; l'inverse est faux.

Et pour l'auditeur, c'est la seule vraie preuve : une configuration lue en texte est vérifiable ligne par ligne.

### Une grammaire de cinq mots

Presque toute la configuration d'un FortiGate tient dans une grammaire minuscule. Cinq commandes, qu'on retrouve partout :

| Commande | Rôle |
|----------|------|
| `config` | **entrer** dans une table de configuration (par exemple celle des interfaces) |
| `edit` | **choisir** (ou créer) une entrée dans cette table |
| `set` | **donner une valeur** à un paramètre de l'entrée |
| `next` | **terminer** l'entrée en cours et passer à la suivante |
| `end` | **quitter** la table et enregistrer |

Une configuration FortiOS ressemble donc toujours à ceci, comme une fiche de renseignements : on ouvre le classeur (`config`), on prend une fiche (`edit`), on remplit les cases (`set`), on range la fiche (`next`), on referme le classeur (`end`).

Le meilleur moyen de comprendre est d'essayer. Commençons par regarder à quoi ressemble une configuration existante, celle de l'interface `port1` telle qu'elle sort d'usine :

```fortios
FGT-01 # show system interface port1
config system interface
    edit "port1"
        set vdom "root"
        set ip 192.168.1.99 255.255.255.0
        set allowaccess ping https ssh http fgfm
        set type physical
        set role lan
        set snmp-index 1
    next
end
```

Lisez-la comme une phrase :

- `config system interface` : « dans la table des interfaces du système… » ;
- `edit "port1"` : « …l'entrée nommée `port1`… » ;
- `set vdom "root"`, `set role lan`… : « …a pour paramètres… » ;
- `next` puis `end` : on referme.

Notez au passage l'adresse par défaut de `port1`, `192.168.1.99`, et les accès autorisés : `ping https ssh http fgfm`. C'est ce qui permet, sur un boîtier neuf, de se brancher sur le premier port pour le configurer.

### Les invites : savoir où l'on est

Remarquez la forme de l'invite. Au niveau principal, c'est `FGT-01 #`. Dès qu'on entre dans une table, FortiOS l'indique entre parenthèses. Je tape maintenant mes premiers réglages (le nom de la machine et son fuseau horaire) :

```fortios
FGT-01 # config system global
FGT-01 (global) # set hostname FGT-01
FGT-01 (global) # set timezone "Europe/Paris"
FGT-01 (global) # end
```

Suivez les invites : `config system global` nous fait entrer dans la table `global` ; la ligne suivante, `set hostname FGT-01`, est tapée à l'intérieur, d'où `FGT-01 (global) #` ; `end` nous ramène au niveau principal. L'invite est votre boussole : **ne tapez jamais une commande sans avoir lu l'invite**.

Et nous pouvons vérifier :

```fortios
FGT-01 # show system global
config system global
    set alias "FortiGate-VM64-KVM"
    set hostname "FGT-01"
    set timezone Europe/Paris
end
```

::: info
Dans notre laboratoire, le FortiGate s'appelait déjà `FGT-01` : votre commande n'a donc rien changé. Un pare-feu neuf porte un nom d'usine tiré de son modèle, par exemple `FortiGate-VM64-KVM` pour une machine virtuelle. Quand on en gère dix, ce nom ne dit plus rien : on le change en premier.
:::

### Table à valeurs et table à entrées

Il y a deux sortes de tables. La table `global` contient des paramètres **uniques** : on entre, on fait `set`, on sort. La table `interface`, elle, contient **plusieurs entrées** (une par interface) : il faut d'abord choisir laquelle avec `edit`. Cela se voit à l'invite : après `edit wan1`, l'invite devient `(wan1)`.

### Se faire aider : le point d'interrogation

La commande la plus utile de la CLI n'en est pas une : c'est la touche `?`. Tapez-la à n'importe quel endroit d'une commande, et FortiOS vous dit **ce que vous pouvez écrire ensuite**.

```fortios
FGT-01 # config ?
alertemail            Configure alert email settings.
antivirus             Configure AntiVirus profiles.
application           Configure application control lists.
authentication        Configure authentication setting.
automation            Automation setting configuration.
casb                  casb attribute-match
diameter-filter       diameter-filter profile
[... 29 lignes omises ...]
webfilter             Configure URL filter lists.
wireless-controller   wireless-controller access-control-list
ztna                  Configure ztna web-portal bookmark.
```

Voici toutes les tables de configuration de premier niveau (une quarantaine ; j'ai raccourci l'affichage). Et à l'intérieur d'une table ?

```fortios
FGT-01 # config system interface
FGT-01 (interface) # edit ?
dmz                 Existing entry dmz.
port1               Existing entry port1.
port2               Existing entry port2.
[... 5 lignes omises ...]
wan1                Existing entry wan1.
wan2                Existing entry wan2.
WORD                Entry name.
FGT-01 (interface) # abort
```

`?` vous a listé les entrées existantes, et indiqué qu'un nom nouveau (`WORD`) est aussi accepté. La commande `abort` m'a fait sortir sans rien modifier.

La touche **Tab** complète le mot en cours, et on peut abréger tout mot tant qu'il reste sans ambiguïté : `conf sys int` est équivalent à `config system interface`. Dans ce cours, j'écris toujours les commandes en entier pour la clarté.

### `show` ou `get` : deux façons de lire

Pour **lire** la configuration, FortiOS offre deux familles de commandes qu'il ne faut pas confondre :

- **`show`** affiche la configuration **sous forme de commandes** et ne montre que ce qui diffère des valeurs par défaut ;
- **`get`** affiche un **état** ou la configuration avec ses valeurs, sous forme de liste. Et pour un état en cours (adresses apprises, sessions, routes) c'est `get` ou `diagnose`.

Comparez avec `get system interface` :

```fortios
FGT-01 # get system interface
== [ port1 ]
name: port1   mode: static    ip: 192.168.1.99 255.255.255.0   status: up    type: physical   src-check: enable    drop-overlapped-fragment: disable    drop-fragment: disable
== [ port2 ]
[... 15 lignes omises ...]
== [ dmz ]
name: dmz   mode: static    ip: 0.0.0.0 0.0.0.0   status: up    type: physical   src-check: enable    drop-overlapped-fragment: disable    drop-fragment: disable
```

Ici, le même `port1` apparaît sur une seule ligne, avec son état (`status: up`). Retenez la règle d'or : **`show` pour relire ce qui a été configuré, `get` pour savoir ce qui se passe**.

Il existe enfin la variante `show full-configuration`, qui affiche aussi les valeurs par défaut. Beaucoup plus longue, mais précieuse pour un audit : elle ne cache rien.

```fortios
FGT-01 # show full-configuration system global
config system global
    set admin-concurrent enable
    set admin-console-timeout 0
    set admin-https-redirect enable
    set admin-lockout-duration 60
    set admin-lockout-threshold 3
    set admin-login-max 100
    set admin-port 80
    set admin-server-cert "self-sign"
    set admin-sport 443
    set admin-ssh-password enable
[... 42 lignes omises ...]
    set user-history-password-threshold 3
    set wireless-controller enable
end
```

::: warning
`show` ne montre pas un paramètre qui a sa valeur par défaut. Si vous cherchez à savoir si `admin-lockout-threshold` est à 3, `show system global` ne répondra rien : le paramètre n'y figure que s'il a été modifié. Pour savoir ce qui est *réellement* appliqué, utilisez toujours `show full-configuration`. C'est un piège classique d'audit.
:::

### Les autres familles de commandes

Outre `config`, `show` et `get`, la CLI comporte deux autres familles :

| Famille | Rôle | Exemples |
|---------|------|----------|
| `execute` | **faire une action** ponctuelle | `execute ping`, `execute reboot`, `execute backup config` |
| `diagnose` | **diagnostiquer** : examiner l'intérieur de la machine | `diagnose sys top`, `diagnose debug flow` |

Nous les rencontrerons tout au long du cours.

### Une règle qui évite des soirées perdues

La CLI de FortiOS applique chaque `end` **immédiatement** : il n'y a ni « valider » ni « appliquer ». Dès que vous tapez `end`, la configuration est active **et** sauvegardée : elle survivra à un redémarrage.

::: warning
C'est à la fois une chance et un risque. Chance : pas d'attente. Risque : si vous changez l'adresse de l'interface par laquelle vous êtes connecté, vous coupez la branche sur laquelle vous êtes assis. Sur un boîtier distant, gardez toujours une seconde voie d'accès (console, ou un autre port) quand vous modifiez ce qui vous relie à lui.
:::

### Exercices

1. Vous êtes dans `config firewall address`, vous avez tapé trois `set` dans `edit "SERVEUR"` et vous réalisez que vous vous êtes trompé d'objet. Comment sortir sans rien enregistrer ? Et si vous aviez déjà tapé `next` ?
2. Quelle différence entre `show system interface port1` et `show full-configuration system interface port1` ? Laquelle donnez-vous à un auditeur qui veut connaître la valeur d'un réglage que personne n'a jamais touché ?
3. Sans quitter ce livre des yeux : par lequel des quatre verbes `show`, `get`, `execute`, `diagnose` commence la commande qui vide une table de sessions ? Qui envoie un ping ? Qui affiche la table de routage ?

::: summary
- On configure FortiOS avec cinq mots : `config`, `edit`, `set`, `next`, `end`.
- L'**invite** indique où l'on est : `FGT-01 #` au niveau principal, `FGT-01 (interface) #` dans une table, `FGT-01 (wan1) #` dans une entrée.
- `?` liste les possibilités à n'importe quel endroit ; Tab complète ; `abort` quitte sans enregistrer.
- `show` relit la configuration modifiée ; `show full-configuration` affiche tout, valeurs par défaut comprises ; `get` donne des états.
- `execute` agit, `diagnose` examine.
- Un `end` applique la configuration tout de suite.
:::

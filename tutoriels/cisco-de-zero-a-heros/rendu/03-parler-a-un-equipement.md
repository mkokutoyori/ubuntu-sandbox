## Parler à un équipement

La première fois que l'on se retrouve devant l'invite d'un routeur, on a l'impression d'être entré dans une pièce sans interrupteur. Pas de menu, pas d'icône, un nom et un chevron. Ce chapitre vous donne l'interrupteur. Nous n'allons rien construire : nous allons apprendre à *circuler*.

Ouvrez `R-ORVALLE`.

### Le point d'interrogation

Si vous ne deviez retenir qu'une seule touche de tout ce livre, ce serait celle-ci :

```ios
R-ORVALLE>?
  clear       Reset functions
  debug       Enable debugging functions
  delete      Delete a file
  dir         List files on a filesystem
  disable     Turn off privileged commands
  disconnect  Close an outgoing connection
  enable      Turn on privileged commands
[... 12 lignes omises ...]
  ssh         Open an SSH connection to a remote host
  telnet      Open a Telnet session
  terminal    Set terminal line parameters
  traceroute  Trace route to destination
  verify      Verify a file
  where       List open outgoing connections
```

`?` affiche tout ce que l'on peut taper à cet endroit, avec une courte explication. Pas besoin de valider : l'aide tombe dès que vous pressez la touche. Aucun administrateur ne connaît IOS par cœur. Tous connaissent `?`.

### Regarder sans toucher

Essayons de configurer quelque chose :

```ios
R-ORVALLE>configure terminal
          ^
% Invalid input detected at '^' marker.
```

Le routeur ne dit pas « vous n'avez pas le droit ». Il dit qu'il ne connaît pas ce mot, et l'accent circonflexe `^` montre l'endroit où il a cessé de comprendre. À ce niveau, la commande n'existe tout simplement pas.

L'explication tient dans l'invite. Le chevron `>` signale le **mode utilisateur** : on peut regarder, pas toucher. Pour avoir les pleins pouvoirs :

```ios
R-ORVALLE>enable
R-ORVALLE#show privilege
Current privilege level is 15
```

`enable`, et le `>` est devenu `#` : le **mode privilégié**. IOS a seize niveaux de privilège, de 0 à 15, et vous venez de passer de 1 à 15.

::: question
Et il ne m'a même pas demandé de mot de passe ?
:::

Eh non. N'importe qui, avec un câble console et une minute devant l'armoire, devient tout-puissant sur ce routeur. C'est la première chose que nous corrigerons, au chapitre suivant.

### Des tiroirs dans des tiroirs

L'interface d'IOS ressemble à un meuble à tiroirs. Chaque tiroir a son invite, et chaque commande a *son* tiroir.

<figure><img src="figures/modes.svg" alt="Les modes d'IOS : utilisateur, privilégié, configuration, interface"/><figcaption>Les tiroirs d'IOS, et les mots qui les ouvrent</figcaption></figure>

Descendons d'un trait jusqu'à une interface, et remontons :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#description Vers l'operateur
R-ORVALLE(config-if)#exit
R-ORVALLE(config)#end
*Jan  4 07:30:05.316: %SYS-5-CONFIG_I: Configured from console by console
```

- `configure terminal` ouvre le tiroir **configuration globale**, `(config)#` : ce qui concerne la machine entière ;
- `interface GigabitEthernet0/0` ouvre à l'intérieur le tiroir de **cette prise-là**, `(config-if)#` ;
- `description` est un simple commentaire, collé sur la prise ;
- `exit` remonte d'un cran, `end` remonte tout en haut d'un seul coup.

La ligne qui commence par `*Jan` est le journal du routeur : « configuré depuis la console, par la console ». Pour l'instant, il ne sait pas *qui* a tapé. Patience.

::: warning
Il n'y a pas de bouton « Appliquer ». En mode configuration, **chaque ligne prend effet à la seconde où vous validez**. C'est grisant sur un routeur vide, et beaucoup moins sur celui qui fait vivre trois cents personnes. Prenez dès aujourd'hui l'habitude de relire avant d'appuyer sur Entrée.
:::

Et si, au fond d'un tiroir, vous avez besoin de *regarder* ? Les commandes `show` vivent dans le mode privilégié. Inutile de tout refermer : `do` les appelle d'où vous êtes.

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#do show interfaces description
Interface                      Status         Protocol Description
Gi0/0                          admin down     down     Vers l'operateur
Gi0/1                          admin down     down
Gi0/2                          admin down     down
R-ORVALLE(config-if)#no description
R-ORVALLE(config-if)#end
*Jan  4 07:30:05.316: %SYS-5-CONFIG_I: Configured from console by console
```

Vous y retrouvez votre étiquette, et juste après, `no description` l'a retirée. C'est la deuxième règle de grammaire d'IOS, d'une simplicité désarmante : **pour défaire une commande, on la retape avec `no` devant**.

### Taper moins

Regardez un administrateur chevronné par-dessus son épaule, et vous ne comprendrez rien. Il tape ceci :

```ios
R-ORVALLE#sh ip int br
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         unassigned      YES unset  administratively down down
GigabitEthernet0/1         unassigned      YES unset  administratively down down
GigabitEthernet0/2         unassigned      YES unset  administratively down down
```

Il a voulu dire `show ip interface brief`. IOS accepte n'importe quelle abréviation, **du moment qu'elle ne désigne qu'un seul mot**. Sinon :

```ios
R-ORVALLE#sh ip i
% Ambiguous command:  "sh ip i"
```

`% Ambiguous command` : « `i` ? `interface` ? `igmp` ? Décidez-vous. » Ajoutez une lettre, et tout rentre dans l'ordre.

La touche **Tab** termine le mot à votre place, et `?` collé à un début de mot montre ce qui pourrait le terminer :

```ios
R-ORVALLE#show ip ro?
  route  IP routing table
```

Séparé par une espace, `?` montre au contraire ce qui peut **suivre** :

```ios
R-ORVALLE#show ip interface ?
  brief  Display interface status summary
  <cr>
```

Le `<cr>` (*carriage return*) signifie : « vous pouvez aussi vous arrêter là et valider ».

Dernier confort : la flèche **haut** rappelle les commandes précédentes. Dans ce livre, j'écrirai toujours les commandes en toutes lettres, pour que vous puissiez les lire. Tapez-les comme il vous plaira.

### Les quatre plaintes d'IOS

IOS ne connaît guère que quatre façons de se plaindre, et vous venez d'en rencontrer deux. Voici la troisième :

```ios
R-ORVALLE#show ip
% Incomplete command.
```

`% Incomplete command` : « jusque-là je vous suis, mais il manque la fin ». Ajoutez une espace, puis `?`.

::: error
```ios
R-ORVALLE#show ip interfaze brief
                  ^
% Invalid input detected at '^' marker.
```

`Invalid input detected at '^' marker`. Le circonflexe est votre ami : il pointe **la première lettre du mot fautif**. Ici, `interfaze`. Ne relisez pas toute la ligne, relisez ce mot-là. S'il est bien écrit, c'est que vous n'êtes pas dans le bon tiroir : regardez l'invite.
:::

La quatrième plainte est la plus sournoise, et nous la verrons au prochain chapitre.

### Lire sans se noyer

La commande reine d'IOS est `show running-config` : elle affiche toute la configuration en cours, c'est-à-dire ce que la machine fait *vraiment*, en ce moment. Sur un équipement en production, c'est vite cinq cents lignes. La barre verticale `|` sert de passoire :

```ios
R-ORVALLE#show running-config | include interface
interface GigabitEthernet0/0
interface GigabitEthernet0/1
interface GigabitEthernet0/2
R-ORVALLE#show running-config | section interface GigabitEthernet0/1
interface GigabitEthernet0/1
 no ip address
 shutdown
!
```

- `| include mot` ne garde que les lignes qui contiennent `mot` ;
- `| section mot` garde les paragraphes entiers qui commencent par `mot` ;
- `| begin mot` commence à la première ligne qui le contient.

Vous apprenez au passage quelque chose : `shutdown` est écrit noir sur blanc dans la configuration de l'interface. Voilà pourquoi le volet est fermé, et voilà ce que `no shutdown` retirera bientôt.

::: remember
Une configuration Cisco est une simple **liste de commandes**. Ce que vous lisez dans `show running-config` est exactement ce qu'il faudrait taper pour refaire la machine. C'est ce qui permettra, plus tard, de la sauvegarder, de la comparer et de la recopier.
:::

### Exercice

Sur `SW-COEUR`, en une seule commande, affichez l'état des prises 21 à 24 et d'aucune autre. (Indice : le mot donné à `include` peut être un motif, et `[1-4]` y signifie « un chiffre de 1 à 4 ».)

::: info
**Correction.**

```ios
SW-COEUR>enable
SW-COEUR#show interfaces status | include 0/2[1-4]
Fa0/21                       connected    1          a-full  a-100 10/100BaseTX
Fa0/22                       connected    1          a-full  a-100 10/100BaseTX
Fa0/23                       connected    1          a-full  a-100 10/100BaseTX
Fa0/24                       notconnect   1            auto   auto 10/100BaseTX
```

Trois câbles branchés, une prise libre. Et vous avez remarqué que le commutateur parle exactement la même langue que le routeur : mêmes modes, même `?`, même passoire. C'est tout l'intérêt d'apprendre IOS une bonne fois.
:::

### En résumé

- `>` regarde, `#` peut tout, `(config)#` modifie la machine, `(config-if)#` modifie une prise.
- `enable`, `configure terminal`, `exit`, `end` : quatre mots pour circuler.
- `?` montre ce qui est possible, `Tab` complète, `no` défait, `do` regarde sans sortir.
- Chaque ligne de configuration agit **immédiatement**.
- `| include`, `| section` et `| begin` filtrent les sorties trop longues.

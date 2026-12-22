## TP : mise en service de l'agence

Vous avez tout ce qu'il faut pour réaliser un premier vrai travail. Ce TP reprend, dans une situation légèrement différente, ce que vous venez d'apprendre. **Essayez de le faire sans regarder la correction** : c'est en cherchant qu'on retient.

### Les consignes

Le directeur de la Caisse vous annonce deux nouvelles :

1. Une **seconde salle de réunion** va ouvrir ; elle sera branchée sur `port3`. Son réseau sera `192.168.30.0/24`, la passerelle sera le FortiGate en `192.168.30.1`. Le FortiGate doit répondre au ping sur cette interface, et **rien d'autre** : personne ne doit pouvoir administrer le pare-feu depuis cette salle. Donnez à l'interface l'alias `SALLE`.
2. L'agence de **Valmont**, dont le réseau est `10.50.0.0/24`, est joignable *via* l'opérateur : son trafic doit être envoyé à la passerelle `203.0.113.1`, par `wan1`. Configurez la route correspondante en lui donnant le numéro 2, et vérifiez qu'elle figure dans la table de routage.

Une fois la vérification faite, **supprimez la route de Valmont** : le projet est reporté, et on ne laisse jamais de configuration inutilisée dans un pare-feu.

Pour vous aider, souvenez-vous de ces commandes : `config system interface`, `config router static`, `show …`, `get router info routing-table static` et, pour effacer une entrée d'une table, `delete`.

### Déroulement

Voici la correction, étape par étape. Commençons par la salle de réunion :

```fortios
FGT-01 # config system interface
FGT-01 (interface) # edit port3
FGT-01 (port3) # set alias "SALLE"
FGT-01 (port3) # set mode static
FGT-01 (port3) # set ip 192.168.30.1 255.255.255.0
FGT-01 (port3) # set allowaccess ping
FGT-01 (port3) # next
FGT-01 (interface) # end
```

Remarquez l'absence de `https` et de `ssh` dans `allowaccess` : seul le ping est autorisé, comme demandé. On vérifie :

```fortios
FGT-01 # show system interface port3
config system interface
    edit "port3"
        set vdom "root"
        set alias "SALLE"
        set role lan
        set mode static
        set ip 192.168.30.1 255.255.255.0
        set allowaccess ping
    next
end
```

Passons à la route vers Valmont :

```fortios
FGT-01 # config router static
FGT-01 (static) # edit 2
new entry '2' added
FGT-01 (2) # set dst 10.50.0.0 255.255.255.0
FGT-01 (2) # set gateway 203.0.113.1
FGT-01 (2) # set device "wan1"
FGT-01 (2) # set comment "Agence de Valmont"
FGT-01 (2) # next
FGT-01 (static) # end
```

Et la table de routage, limitée aux routes statiques :

```fortios
FGT-01 # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [10/0] via 203.0.113.1, wan1, [1/0]

S       10.50.0.0/24 [10/0] via 203.0.113.1, wan1, [1/0]
```

On voit `10.50.0.0/24` sortir par `wan1` via l'opérateur, à côté de la route par défaut. Il reste à nettoyer :

```fortios
FGT-01 # config router static
FGT-01 (static) # delete 2
FGT-01 (static) # end
FGT-01 # show router static
config router static
    edit 1
        set dst 0.0.0.0 0.0.0.0
        set gateway 203.0.113.1
        set device "wan1"
    next
end
```

La route a disparu de la configuration. Vérifions que la table de routage est revenue à son état précédent :

```fortios
FGT-01 # get router info routing-table static
Routing table for VRF=0

S*      0.0.0.0/0 [10/0] via 203.0.113.1, wan1, [1/0]
```

::: remember
Le travail d'un administrateur ne s'arrête pas à « ça marche ». Il consiste aussi à **vérifier** (relire la configuration, lire la table de routage) et à **nettoyer** (ne rien laisser derrière soi). C'est exactement ce qu'un auditeur recherche.
:::

### Pour aller plus loin

- Que se passerait-il si vous aviez écrit la route de Valmont avec `set device "port1"` ? Essayez, et lisez la table de routage : que remarquez-vous ?
- Ajoutez `https` à `allowaccess` de `port3`, puis demandez-vous : qui, dans la salle de réunion, pourrait tenter de se connecter à l'administration du pare-feu ? Annulez ensuite le réglage.

À ce stade, le laboratoire est dans l'état du point de contrôle `01-reseau-de-base.json`. Vous pouvez le comparer au vôtre : mêmes interfaces, même route par défaut. La partie 2 va maintenant donner à ce réseau ce qui lui manque : le droit de communiquer.

::: summary
- Un TP se fait **avant** de lire la correction.
- Interface, route, vérification, nettoyage : les quatre gestes de base d'un changement de configuration.
- `delete` supprime une entrée d'une table ; on relit toujours le résultat.
:::

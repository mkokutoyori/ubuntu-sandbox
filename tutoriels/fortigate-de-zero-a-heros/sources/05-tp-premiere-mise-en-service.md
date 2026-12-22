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

{{step:tp1-interface}}

Remarquez l'absence de `https` et de `ssh` dans `allowaccess` : seul le ping est autorisé, comme demandé. On vérifie :

{{step:tp1-verifier-interface}}

Passons à la route vers Valmont :

{{step:tp1-route}}

Et la table de routage, limitée aux routes statiques :

{{step:tp1-table}}

On voit `10.50.0.0/24` sortir par `wan1` via l'opérateur, à côté de la route par défaut. Il reste à nettoyer :

{{step:tp1-nettoyage}}

La route a disparu de la configuration. Vérifions que la table de routage est revenue à son état précédent :

{{step:tp1-table-apres}}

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

## SD-WAN : deux liens Internet valent mieux qu'un

Une agence dont l'unique lien Internet tombe, c'est une agence qui ferme : plus de virement, plus de consultation de compte. La parade est simple en principe : **deux liens**, chez deux opérateurs différents. Mais cela soulève des questions. Par lequel faire sortir le trafic ? Comment savoir qu'un lien est *mauvais* (pas seulement coupé) ? Comment basculer sans que personne ne s'en aperçoive ?

C'est le rôle du **SD-WAN** (*Software-Defined Wide Area Network*) : traiter plusieurs liens comme **un seul réseau virtuel**, mesurer en permanence leur qualité, et choisir pour chaque type de trafic le meilleur chemin.

### Un second laboratoire

Pour ne pas bouleverser l'agence de Brumevent (dont l'interface `wan1` est déjà utilisée par des routes, des politiques et des tunnels), nous construisons ce chapitre dans un **laboratoire à part** : l'agence de Sombreval, à ouvrir avec le fichier `06-sdwan-depart.json`. Il comporte un FortiGate `FGT-SD` relié à **deux opérateurs** (`R-OPA` et `R-OPB`), qui mènent tous deux, par une dorsale commune, au même serveur `CIBLE`. Un poste, `PC-SD`, sert de client.

::: info
Ce choix a une raison de fond, que vous rencontrerez dans la vraie vie. Une interface ne peut rejoindre un SD-WAN que si **plus rien ne la référence** : ni politique, ni route, ni objet. FortiOS la refuse tant qu'il reste des références (`diagnose sys cmdb refcnt show` les liste). Migrer un pare-feu en production vers le SD-WAN, c'est d'abord remplacer, partout, l'interface par la **zone** SD-WAN. Mieux vaut y penser dès la conception.
:::

On commence par adresser les interfaces, comme au chapitre 4 :

{{step:ch18-interfaces}}

### Les membres et la zone

Un SD-WAN FortiOS se compose de trois éléments :

- des **membres** : les interfaces physiques (ici deux liens) ;
- une **zone** qui les regroupe : c'est elle qu'on utilisera dans les politiques et les routes, à la place des interfaces individuelles ;
- des **règles** qui disent quel membre utiliser pour quel trafic.

{{step:ch18-zone-membres}}

Chaque membre a une **passerelle** (le routeur de l'opérateur) et une **priorité** (1 = préféré). Ensuite, la route par défaut ne désigne plus une interface, mais la **zone** :

{{step:ch18-route-zone}}

Un seul chemin apparaît dans la table (`port1`, le membre prioritaire) : FortiOS n'installe que le meilleur. L'autre lien reste en réserve. Et la politique de sortie vise, elle aussi, la zone :

{{step:ch18-politique}}

Vérifions que le trafic sort bien :

{{step:ch18-trafic}}

### Mesurer la qualité d'un lien

Un lien « allumé » n'est pas forcément un lien « bon ». Il peut perdre des paquets, avoir une latence énorme ou une gigue (variation de latence) qui rend une communication vocale inaudible. Le SD-WAN s'appuie donc sur des **sondes de santé** (*health checks*) : en permanence, le FortiGate envoie de petits paquets vers des serveurs de référence, par chaque lien, et mesure.

On définit aussi un **contrat de qualité** (SLA, *service level agreement*) : au-delà de certains seuils de latence, de gigue ou de perte, le lien est considéré comme dégradé :

{{step:ch18-sante}}

La sonde envoie un ping toutes les 500 ms ; elle déclare un lien mort après 5 échecs consécutifs (`failtime`), vivant après 5 réussites (`recoverytime`). Le contrat exige moins de 150 ms de latence, moins de 30 ms de gigue, moins de 2 % de perte. Laissons passer un peu de temps, puis lisons les mesures :

{{step:ch18-mesure}}

`state(alive)` : le lien répond. Les mesures (`packet-loss`, `latency`, `jitter`) sont celles de la sonde, et `sla_map=0x1` signifie que le contrat est tenu : le bit de la règle SLA 1 est levé. Un lien dont le `sla_map` tombe à `0x0` est vivant mais **hors contrat**.

::: info
Dans un vrai boîtier, la sonde fonctionne en continu et la vue affiche l'état courant. Dans le simulateur, qui n'a pas de tâche de fond, les sondes dues depuis la configuration sont rejouées au moment où vous lisez la vue (jusqu'à douze tours). Le résultat est le même : il faut simplement avoir laissé s'écouler un peu de temps depuis la configuration.
:::

::: summary
- Le **SD-WAN** réunit plusieurs liens en une **zone** et choisit le meilleur chemin selon la qualité mesurée.
- Une interface ne rejoint un SD-WAN que si plus rien ne la référence ; on remplace partout l'interface par la zone.
- Les **membres** portent la passerelle et une priorité ; la route par défaut et les politiques désignent la **zone**.
- Une **sonde de santé** mesure en continu latence, gigue et perte ; un **SLA** fixe les seuils d'un lien acceptable.
- `diagnose sys sdwan health-check` montre `state(alive|dead)`, les mesures et `sla_map`.
:::

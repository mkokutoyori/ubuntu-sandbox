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

Chaque membre a une **passerelle** (le routeur de l'opérateur) et une **priorité** (1 = préféré ; c'est la valeur par défaut, que `show` n'écrit pas). La configuration affichée contient aussi des éléments d'usine que nous n'avons pas créés : une zone `virtual-wan-link`, où tombe tout membre auquel on n'indique pas de zone, et cinq sondes toutes prêtes (`Default_DNS`, `Default_Gmail`…) qui ne surveillent rien tant qu'on ne leur donne pas de membre. Ensuite, la route par défaut ne désigne plus une interface (`device`), mais la **zone** (`sdwan-zone`). Elle n'a pas de passerelle : chaque membre apporte la sienne.

{{step:ch18-route-zone}}

Deux lignes pour une seule destination : chaque membre de la zone a apporté son chemin. Les deux premiers nombres, `[1/0]`, sont la distance et la métrique que vous connaissez : une route qui passe par une zone SD-WAN a une distance de **1** par défaut, au lieu de 10. Les deux derniers sont la **priorité** et le poids. À distance égale, la plus petite priorité l'emporte : le trafic part donc par `port1` (`[1/0]`), et `port4` (`[2/0]`) attend son tour.

Et la politique de sortie vise, elle aussi, la zone :

{{step:ch18-politique}}

Vérifions que le trafic sort bien :

{{step:ch18-trafic}}

### Mesurer la qualité d'un lien

Un lien « allumé » n'est pas forcément un lien « bon ». Il peut perdre des paquets, avoir une latence énorme ou une gigue (variation de latence) qui rend une communication vocale inaudible. Le SD-WAN s'appuie donc sur des **sondes de santé** (*health checks*) : en permanence, le FortiGate envoie de petits paquets vers des serveurs de référence, par chaque lien, et mesure.

On définit aussi un **contrat de qualité** (SLA, *service level agreement*) : au-delà de certains seuils de latence, de gigue ou de perte, le lien est considéré comme dégradé :

{{step:ch18-sante}}

La sonde envoie un ping toutes les 500 ms ; elle déclare un lien mort après 5 échecs consécutifs (`failtime`), vivant après 5 réussites (`recoverytime`). Le contrat exige moins de 150 ms de latence, moins de 30 ms de gigue, moins de 2 % de perte. Laissons passer un peu de temps, puis lisons les mesures :

{{step:ch18-mesure}}

`state(alive)` : le lien répond. Les mesures (`packet-loss`, `latency`, `jitter`, en millisecondes) sont celles de la sonde ; dans notre laboratoire les câbles sont courts, la latence se compte en millièmes de milliseconde. `mos` (*mean opinion score*) les résume en une note de 1 à 4,4, celle qu'un auditeur humain donnerait à une conversation téléphonique passée sur ce lien. Les trois `bandwidth` donnent le débit encore disponible en envoi, en réception et au total, en kbit/s. Enfin, `sla_map=0x1` signifie que le contrat est tenu : le bit de la règle SLA 1 est levé. Un lien dont le `sla_map` tombe à `0x0` est vivant mais **hors contrat**.

::: info
Dans un vrai boîtier, la sonde fonctionne en continu et la vue affiche l'état courant. Dans le simulateur, qui n'a pas de tâche de fond, les sondes dues depuis la configuration sont rejouées au moment où vous lisez la vue (jusqu'à douze tours). Le résultat est le même : il faut simplement avoir laissé s'écouler un peu de temps depuis la configuration.
:::

### Une règle : choisir selon le contrat

Nous savons mesurer ; il reste à **décider**. Une règle SD-WAN (`config service`) dit, pour un trafic donné, comment choisir le membre. Avec `mode sla`, c'est le premier membre de la liste **qui tient son contrat** :

{{step:ch18-regle}}

Tant que le lien A respecte ses seuils, il sert ; dès qu'il les dépasse, le lien B prend la suite.

### Le jour où l'opérateur A tombe

Vérifions. Le cas intéressant n'est pas le câble arraché : c'est la panne **chez l'opérateur**, plus loin, quand notre interface `port1` reste allumée. Coupons donc, sur `R-OPA`, l'interface qui mène à la dorsale :

{{step:ch18-panne}}

Laissons passer quelques secondes, puis regardons ce que le FortiGate en a compris :

{{step:ch18-panne-vue}}

`state(dead)` pour le membre 1 : les sondes n'ont plus de réponse. Le FortiGate a **retiré** ce lien de la table de routage, et la route par défaut sort maintenant par `port4`. Pour l'utilisateur, il ne s'est rien passé :

{{step:ch18-panne-trafic}}

::: remember
Une route statique ordinaire n'aurait rien vu : `port1` était toujours « up », et le trafic serait parti dans le vide. C'est la **sonde** qui fait la différence entre un lien allumé et un lien qui fonctionne.
:::

L'opérateur répare :

{{step:ch18-retour}}

Après quelques sondes réussies (`recoverytime`), le lien A reprend sa place :

{{step:ch18-retour-vue}}

À ce stade, le laboratoire est dans l'état du point de contrôle `06-sdwan.json`.

### Exercices

1. Le lien A répond, mais sa latence passe de 10 à 400 millisecondes. Une simple route statique de secours aurait-elle basculé ? Et notre règle ?
2. Votre sonde interroge l'adresse du routeur de l'opérateur, juste au bout du câble. En quoi est-ce insuffisant ?
3. Pendant la bascule, les téléchargements en cours sont coupés, alors que les nouvelles pages s'affichent. Pourquoi ?

::: summary
- Le **SD-WAN** réunit plusieurs liens en une **zone** et choisit le meilleur chemin selon la qualité mesurée.
- Une interface ne rejoint un SD-WAN que si plus rien ne la référence ; on remplace partout l'interface par la zone.
- Les **membres** portent la passerelle et une priorité ; la route par défaut et les politiques désignent la **zone**.
- Une **sonde de santé** mesure en continu latence, gigue et perte ; un **SLA** fixe les seuils d'un lien acceptable.
- Une **règle** (`config service`) choisit le membre ; quand une sonde déclare un lien mort, sa route est retirée et le trafic passe par l'autre.
- `diagnose sys sdwan health-check` montre `state(alive|dead)`, les mesures et `sla_map`.
:::

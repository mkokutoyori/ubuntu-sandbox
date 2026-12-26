## EtherChannel : deux câbles pour de vrai

Basile est vexé. Six ans que son second câble ne sert à rien. « Et si on lui trouvait un travail ? » proposez-vous.

### Un gros câble au lieu de deux

Spanning-tree bloque `Fa0/22` parce que deux câbles parallèles forment une boucle. Mais si les deux commutateurs se mettaient d'accord pour dire : « ces deux câbles n'en sont *qu'un* » ? Plus de boucle, donc plus rien à bloquer, et les deux travaillent.

C'est exactement ce que fait **EtherChannel** : il réunit de deux à huit liaisons en une seule interface logique, le **Port-channel**. Le trafic se répartit entre les câbles, et si l'un d'eux meurt, les autres continuent sans que personne, pas même spanning-tree, ne s'en aperçoive.

### Se mettre d'accord

Deux commutateurs peuvent en convenir par un protocole normalisé, **LACP** (IEEE 802.3ad, aujourd'hui 802.1AX). Chacun annonce : « je suis d'accord pour grouper ces prises ». Cela évite un malentendu redoutable, où un côté groupe et l'autre non.

{{step:ch11-coeur}}

Rien ne se passe encore : `SW-COEUR` propose, personne ne répond. Allons de l'autre côté :

{{step:ch11-accueil}}

`joined port-channel Port-channel1` : à la seconde où les deux sont d'accord, le groupe est formé.

{{step:ch11-resume}}

Deux paires de parenthèses à savoir lire :

- `Po1(SU)` : `S` pour couche 2 (*Layer2*), `U` pour *in use*. Le groupe est en service ;
- `Fa0/21(P)` : `P` pour *bundled in port-channel*. Ce câble-là travaille dans le groupe.

Toute autre lettre derrière un câble mérite une enquête : `I`, il travaille en solitaire ; `s`, suspendu parce que sa configuration diffère ; `D`, il est mort.

### Et spanning-tree ?

{{step:ch11-stp}}

`Fa0/21` et `Fa0/22` ont disparu de la liste. Il n'y a plus qu'un `Po1`, et il est `FWD`. Son coût est descendu à 12 : à deux, on est « plus près ».

::: question
Donc 200 Mbit/s entre l'accueil et le cœur ?
:::

Oui, mais **pas pour une seule conversation**. Le commutateur choisit un câble par conversation, d'après les adresses, et s'y tient, pour que les trames n'arrivent pas dans le désordre. Un unique gros téléchargement ira donc à 100. Vingt personnes qui travaillent se partageront 200. On élargit la route, on ne fait pas rouler les voitures plus vite.

### Couper un câble

{{step:ch11-coupure}}

{{step:ch11-survie}}

{{step:ch11-membre}}

`Fa0/21(D)`, *down*. L'autre porte tout, tout seul. Aucun recalcul d'arbre, aucune seconde perdue.

{{step:ch11-retablir}}

::: remember
Spanning-tree **survit** à la panne d'un câble en changeant de chemin. EtherChannel ne change même pas de chemin. Entre deux mêmes équipements, préférez EtherChannel ; entre trois, laissez spanning-tree faire son métier. Le musée a désormais les deux.
:::

### Une seule configuration

À partir de maintenant, on ne configure plus `Fa0/21` ni `Fa0/22`, mais `interface Port-channel1`, et les membres suivent.

::: error
**`Fa0/22(s)`, suspendu.** Un membre refuse de rejoindre le groupe quand il ne lui ressemble pas : autre mode, autre VLAN natif, autre liste de VLAN admis, autre vitesse. C'est la panne classique de celui qui a modifié *une* des deux prises. Remettez-les à l'identique, puis modifiez toujours le Port-channel.
:::

### Exercice

LACP a deux attitudes : `active` (je propose) et `passive` (j'accepte si on me propose). Il existe aussi `on` : je groupe d'office, sans parler à personne. Complétez de tête, puis vérifiez sur `SW-COEUR` ce que le Port-channel a hérité de ses membres.

| Un côté | L'autre côté | Le groupe se forme ? |
|---|---|---|
| `active` | `active` | ? |
| `active` | `passive` | ? |
| `passive` | `passive` | ? |
| `on` | `active` | ? |

::: info
**Correction.** Oui ; oui ; **non**, chacun attend poliment que l'autre commence ; **non**, l'un parle à quelqu'un qui n'écoute pas. Cette dernière combinaison est la pire, parce que le côté `on` se croit groupé et que l'autre non : c'est la recette d'une boucle. Prenez l'habitude de mettre `active` des deux côtés.

{{step:ch11-ex}}

Le Port-channel a repris le trunk que portaient ses prises : mode, VLAN natif, liste admise.
:::

### En résumé

- **EtherChannel** réunit plusieurs câbles en une seule interface logique, `Port-channel`.
- `channel-group 1 mode active` des deux côtés, et LACP s'assure que tout le monde est d'accord.
- `show etherchannel summary` : on veut voir `SU` et des `P`.
- Le débit s'additionne entre les conversations, pas au sein d'une seule.
- On configure le Port-channel, jamais ses membres un par un.

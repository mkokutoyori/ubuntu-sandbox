## TP : dépanner le tunnel de Valmont

Trois pannes vont frapper le tunnel de Valmont, et le directeur vous appelle à chaque fois : « Valmont ne répond plus ! ». Votre travail n'est pas de **réparer au hasard**, mais de **diagnostiquer** : repérer, dans l'ordre, *à quelle couche* se trouve le problème.

### La méthode

Face à un VPN qui ne marche pas, on remonte toujours la même chaîne, du plus bas au plus haut :

1. **La passerelle distante est-elle joignable ?** (`execute ping`)
2. **La phase 1 est-elle montée ?** (authentification, secret, algorithmes)
3. **La phase 2 est-elle montée ?** (sélecteurs) : `get vpn ipsec tunnel summary`
4. **Le trafic arrive-t-il dans le tunnel ?** (route, politique)
5. **La politique de l'autre côté laisse-t-elle passer ?**

Une panne se trouve toujours à un seul de ces niveaux. Trouver lequel, c'est déjà la moitié du travail.

### Panne n° 1 : le secret ne correspond plus

Quelqu'un a changé le secret partagé sur `FGT-01`, sans prévenir Valmont :

{{step:tp4-panne1-cle}}

Résultat côté utilisateur :

{{step:tp4-panne1-ping}}

Que dit l'état du tunnel ?

{{step:tp4-panne1-etat}}

`selectors(total,up): 1/0` : le sélecteur est déclaré, mais **aucun n'est actif**. Les deux FortiGate se joignent (on l'a vérifié) donc la panne est plus haut : l'authentification. On rétablit le secret :

{{step:tp4-panne1-reparation}}

{{step:tp4-panne1-verif}}

### Panne n° 2 : les sélecteurs ne sont plus miroirs

Un administrateur de Valmont a « corrigé » le réseau distant dans la phase 2 de `FGT-02` avec une mauvaise adresse :

{{step:tp4-panne2-selecteur}}

{{step:tp4-panne2-etat}}

Même symptôme (`1/0`), mais cause différente : cette fois, la phase 1 est bonne, c'est la **phase 2** qui n'aboutit pas, parce que les deux côtés ne s'accordent pas sur le trafic à protéger. Pour les départager, on relit la phase 2 de chaque côté et on les compare. Réparation :

{{step:tp4-panne2-reparation}}

{{step:tp4-panne2-verif}}

### Panne n° 3 : le tunnel est monté, mais rien ne passe

Dernier cas, le plus vicieux : quelqu'un a supprimé la politique d'entrée de `FGT-02`.

{{step:tp4-panne3-politique}}

{{step:tp4-panne3-ping}}

Plus rien ne passe. Pourtant :

{{step:tp4-panne3-etat}}

`selectors(total,up): 1/1` : **le tunnel est parfaitement monté**. Voilà pourquoi il ne faut jamais s'arrêter à « le VPN est up ». Le tunnel n'est qu'une interface ; c'est la politique qui autorise le trafic à la traverser, et ici la politique d'arrivée de Valmont manque : le refus implicite jette les paquets à la sortie du tunnel. On la recrée :

{{step:tp4-panne3-reparation}}

{{step:tp4-panne3-verif}}

::: remember
Un VPN « up » ne veut pas dire un VPN « qui marche ». Trois couches distinctes, trois pannes distinctes : **authentification** (phase 1), **sélecteurs** (phase 2), **autorisation** (politiques). On vérifie chacune dans l'ordre.
:::

### Pour aller plus loin

- Que se passerait-il si la route `10.50.0.0/24` via le tunnel était supprimée sur `FGT-01` ? Quel message recevrait `PC-ADMIN` ?
- Les deux FortiGate sont chacun joignables en ping depuis l'autre. Quel réglage de `allowaccess` faudrait-il retirer pour qu'un attaquant d'Internet ne puisse pas sonder `wan1` ?

À ce stade, le laboratoire est dans l'état du point de contrôle `04-vpn-ipsec.json`.

::: summary
- On dépanne un VPN **par couches** : joignabilité, phase 1, phase 2, route, politiques.
- `selectors(total,up): 1/0` : le tunnel n'est pas monté (secret ou sélecteurs) ; `1/1` : il est monté, le problème est ailleurs.
- Un tunnel est une interface : sans politique dans les deux sens, rien ne le traverse.
:::

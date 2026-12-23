## TP : une nuit de maintenance

L'opérateur Sud vous écrit : « Intervention sur notre réseau cette nuit, de 2 h à 4 h. Votre liaison sera coupée. » Le directeur, lui, vous a prévenu : « Les distributeurs automatiques passent par le siège. Pas une seconde de coupure. »

### Les consignes

Repartez du point de contrôle `24-siege-supervision.json`.

1. Avant de toucher à quoi que ce soit, faites en sorte d'être **averti par courriel** à chaque changement d'état d'un opérateur, avec un message **court** : seulement la phrase utile, pas toute la ligne de journal.
2. Retirez l'opérateur Sud du service **proprement**, avant qu'il ne coupe de lui-même. Vous ne devez toucher ni aux interfaces, ni aux câbles.
3. Prouvez qu'aucun service n'est touché : le siège, la filiale et le site public.
4. Remettez tout en place, et prouvez que l'on est revenu à la situation d'origine.
5. L'auditrice interne pose une dernière question : « L'administrateur de la filiale peut-il profiter de la nuit pour modifier la configuration générale ? Et si quelqu'un essaie, le saurons-nous ? » Répondez par des preuves.

Quelques indices si vous êtes bloqué :

- le numéro de l'événement se trouve à la fin du chapitre 28 ;
- `%%log%%` insère toute la ligne ; `%%log.msg%%` n'en insère qu'un champ ;
- un voisin BGP a un réglage `shutdown`.

À vous !

### Correction

#### 1. Être prévenu

{{step:tp6-alerte-bgp}}

Le déclencheur vise l'événement `20300`, les zéros de tête sont inutiles. Un second automatisme, donc une seconde action : on aurait pu réutiliser `PREVENIR-SECURITE`, mais l'objet du courriel aurait parlé de connexion refusée. À trois heures du matin, un objet clair vaut de l'or.

#### 2. Se retirer proprement

{{step:tp6-maintenance}}

`shutdown enable` ferme la session **en le disant** au voisin : il retire nos routes aussitôt, et nous les siennes. Le trafic a déjà basculé sur `wan1` quand la vraie coupure arrive.

::: question
Pourquoi ne pas simplement attendre la coupure ? Au chapitre 28, la bascule était immédiate.
:::

Parce que nous avions coupé **notre** interface, ce que le pare-feu voit sur-le-champ. Si la panne se produit plus loin, au cœur du réseau de l'opérateur, le lien reste allumé et il faut attendre la fin du `holdtime`, soit trente secondes de trafic perdu. Une maintenance annoncée n'est pas une panne : on la devance.

#### 3. Prouver que rien n'est coupé

Le siège, la filiale, puis le site public vu d'Internet :

{{step:tp6-siege}}

{{step:tp6-filiale}}

{{step:tp6-public}}

Et l'alerte est arrivée :

{{step:tp6-courriel}}

Notez que la filiale n'a rien eu à faire : son VDOM envoie tout à `root`, qui choisit le bon opérateur. C'est l'avantage de n'avoir le routage Internet qu'à un seul endroit.

#### 4. Revenir à la normale

{{step:tp6-fin-maintenance}}

{{step:tp6-retour}}

Les deux voisins montrent un nombre, et la route repasse par `wan2`. La situation est bien celle d'avant.

::: remember
Une intervention se termine par un test, pas par une commande. Et ce test est **le même** qu'avant l'intervention : sinon, que comparez-vous ?
:::

#### 5. Répondre à l'auditrice

L'administrateur de la filiale essaie d'entrer dans la configuration globale, puis demande la liste des politiques :

{{step:tp6-debordement}}

Refusé pour l'une, et réduit à son propre domaine pour l'autre. Quant à la trace, elle est sur le collecteur, hors de sa portée :

{{step:tp6-preuve}}

On sait quand il s'est connecté, d'où, et quand il est parti. Réponse à l'auditrice, en une phrase : « Non, et oui. Voici les deux captures. »

### Pour aller plus loin

- Pendant la maintenance, nous n'avions plus qu'un opérateur. Si le Nord était tombé à ce moment, qu'aurions-nous perdu ? Et le trafic IPv6 ?
- Ajoutez un automatisme sur la **modification de configuration** (`logid` `0100044547`). Combien de courriels recevrez-vous en une journée normale ? Est-ce une bonne alerte ?
- Le directeur demande un rapport d'une page sur cette nuit. Quelles captures y mettez-vous, et dans quel ordre ?

Le point de contrôle `25-siege-tp.json` contient la correction.

::: summary
- Une maintenance se **prépare** : l'alerte d'abord, la bascule volontaire ensuite, la coupure en dernier.
- `set shutdown enable` sur un voisin BGP retire un opérateur du service sans perte.
- On prouve la continuité **service par service**, du point de vue de chaque utilisateur.
- Une question d'audit se traite par une **preuve**, pas par une affirmation.
:::

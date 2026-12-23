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

```fortios
FGT-SRG # config global
FGT-SRG (global) # config system automation-trigger
FGT-SRG (automation-trigger) # edit "OPERATEUR-PERDU"
new entry 'OPERATEUR-PERDU' added
FGT-SRG (OPERATEUR-PERDU) # set event-type event-log
FGT-SRG (OPERATEUR-PERDU) # set logid 20300
FGT-SRG (OPERATEUR-PERDU) # next
FGT-SRG (automation-trigger) # end
FGT-SRG (global) # config system automation-action
FGT-SRG (automation-action) # edit "PREVENIR-RESEAU"
new entry 'PREVENIR-RESEAU' added
FGT-SRG (PREVENIR-RESEAU) # set action-type email
FGT-SRG (PREVENIR-RESEAU) # set email-to "securite@brumevent.example"
FGT-SRG (PREVENIR-RESEAU) # set email-from "fgt-srg@brumevent.example"
FGT-SRG (PREVENIR-RESEAU) # set email-subject "Etat des operateurs"
FGT-SRG (PREVENIR-RESEAU) # set message "%%log.msg%%"
FGT-SRG (PREVENIR-RESEAU) # next
FGT-SRG (automation-action) # end
FGT-SRG (global) # config system automation-stitch
FGT-SRG (automation-stitch) # edit "ALERTE-OPERATEUR"
new entry 'ALERTE-OPERATEUR' added
FGT-SRG (ALERTE-OPERATEUR) # set trigger "OPERATEUR-PERDU"
FGT-SRG (ALERTE-OPERATEUR) # config actions
FGT-SRG (actions) # edit 1
new entry '1' added
FGT-SRG (1) # set action "PREVENIR-RESEAU"
FGT-SRG (1) # set required enable
FGT-SRG (1) # next
FGT-SRG (actions) # end
FGT-SRG (ALERTE-OPERATEUR) # next
FGT-SRG (automation-stitch) # end
FGT-SRG (global) # end
```

Le déclencheur vise l'événement `20300`, les zéros de tête sont inutiles. Un second automatisme, donc une seconde action : on aurait pu réutiliser `PREVENIR-SECURITE`, mais l'objet du courriel aurait parlé de connexion refusée. À trois heures du matin, un objet clair vaut de l'or.

#### 2. Se retirer proprement

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # edit root
FGT-SRG (root) # config router bgp
FGT-SRG (bgp) # config neighbor
FGT-SRG (neighbor) # edit "198.18.20.1"
FGT-SRG (198.18.20.1) # set shutdown enable
FGT-SRG (198.18.20.1) # next
FGT-SRG (neighbor) # end
FGT-SRG (bgp) # end
FGT-SRG (root) # get router info routing-table bgp
Routing table for VRF=0

B       198.51.100.0/24 [20/0] via 198.18.10.1, wan1, 00:00:00, [1/0]
FGT-SRG (root) # end
```

`shutdown enable` ferme la session **en le disant** au voisin : il retire nos routes aussitôt, et nous les siennes. Le trafic a déjà basculé sur `wan1` quand la vraie coupure arrive.

::: question
Pourquoi ne pas simplement attendre la coupure ? Au chapitre 28, la bascule était immédiate.
:::

Parce que nous avions coupé **notre** interface, ce que le pare-feu voit sur-le-champ. Si la panne se produit plus loin, au cœur du réseau de l'opérateur, le lien reste allumé et il faut attendre la fin du `holdtime`, soit trente secondes de trafic perdu. Une maintenance annoncée n'est pas une panne : on la devance.

#### 3. Prouver que rien n'est coupé

Le siège, la filiale, puis le site public vu d'Internet :

```console
root@pc-srg:~# curl -s -m 5 "http://198.51.100.50/"; echo "[code=$?]"
<html><body><h1>Un site sur Internet</h1></body></html>
[code=0]
```

```console
root@pc-filiale:~# curl -s -m 5 "http://198.51.100.50/"; echo "[code=$?]"
<html><body><h1>Un site sur Internet</h1></body></html>
[code=0]
```

```console
root@externe:~# curl -s -m 5 http://203.0.113.10/
<html><body><h1>Caisse de Brumevent - site public</h1></body></html>
```

Et l'alerte est arrivée :

```console
root@srv-sup:~# tail -n 8 /var/mail/securite
	for <securite@brumevent.example>; Wed, 23 Dec 2026 01:06:45 +0000 (UTC)
From: fgt-srg@brumevent.example
To: securite@brumevent.example
Reply-To: DoNotReply@fortinet-notifications.com
Subject: Etat des operateurs

BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198.18.20.1 Down BGP Notification CEASE
```

Notez que la filiale n'a rien eu à faire : son VDOM envoie tout à `root`, qui choisit le bon opérateur. C'est l'avantage de n'avoir le routage Internet qu'à un seul endroit.

#### 4. Revenir à la normale

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # edit root
FGT-SRG (root) # config router bgp
FGT-SRG (bgp) # config neighbor
FGT-SRG (neighbor) # edit "198.18.20.1"
FGT-SRG (198.18.20.1) # set shutdown disable
FGT-SRG (198.18.20.1) # next
FGT-SRG (neighbor) # end
FGT-SRG (bgp) # end
FGT-SRG (root) # end
```

```fortios
FGT-SRG # config vdom
FGT-SRG (vdom) # edit root
FGT-SRG (root) # get router info bgp summary
BGP router identifier 198.18.10.2, local AS number 64500
BGP table version is 6
2 BGP AS-PATH entries
0 BGP community entries

Neighbor        V         AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd
198.18.10.1    4      64501      18      18        1    0    0 00:02:33        1
198.18.20.1    4      64502      18      18        5    0    0 00:02:30        1

Total number of neighbors 2
FGT-SRG (root) # get router info routing-table bgp
Routing table for VRF=0

B       198.51.100.0/24 [20/0] via 198.18.20.1, wan2, 00:02:30, [1/0]
FGT-SRG (root) # end
```

Les deux voisins montrent un nombre, et la route repasse par `wan2`. La situation est bien celle d'avant.

::: remember
Une intervention se termine par un test, pas par une commande. Et ce test est **le même** qu'avant l'intervention : sinon, que comparez-vous ?
:::

#### 5. Répondre à l'auditrice

L'administrateur de la filiale essaie d'entrer dans la configuration globale, puis demande la liste des politiques :

```console
root@pc-filiale:~# sshpass -p 'Filiale-2026!' ssh -o StrictHostKeyChecking=accept-new admin.filiale@10.80.10.1 "config global"
command parse error before 'global'
Command fail. Return code 1
NOTE: unknown configuration path "global". Type `config ?` for the list of branches.
root@pc-filiale:~# sshpass -p 'Filiale-2026!' ssh -o StrictHostKeyChecking=accept-new admin.filiale@10.80.10.1 "show firewall policy" | grep name
        set name "Filiale-vers-Siege"
```

Refusé pour l'une, et réduit à son propre domaine pour l'autre. Quant à la trace, elle est sur le collecteur, hors de sa portée :

```console
root@srv-sup:~# grep -c "admin.filiale" /var/log/fortigate.log
4
root@srv-sup:~# grep "admin.filiale" /var/log/fortigate.log | tail -n 1
Dec 23 01:09:15 10.70.10.1 date=2026-12-23 time=02:09:15 eventtime=1797988155595351600 logid="0100032003" type="event" subtype="system" level="information" vd="FILIALE" devname="FGT-SRG" devid="FGVMEV0025224903" logdesc="Admin logout successful" user="admin.filiale" ui="ssh(10.80.10.10)" method="ssh" srcip=10.80.10.10 dstip=10.80.10.1 action="logout" status="success" reason="none" msg="Administrator admin.filiale logged out from ssh(10.80.10.10)"
```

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

## TP : dimanche, trois heures du matin

Lundi matin, huit heures cinq. Le patron vous attend devant la machine à café, une tasse dans chaque main et une mine de lendemain de tempête.

> « Dimanche, vers trois heures du matin, plus rien ne marchait. La boutique en ligne était injoignable, les commandes ne partaient plus, et ce matin tout est revenu tout seul. Et mon neveu me dit qu'un pirate a essayé quarante mots de passe cette nuit-là ! Qu'est-ce qui s'est passé ? Et surtout : est-ce que ça va recommencer ? »

Vous connaissez cette scène. Elle ouvrait ce cours, il y a vingt-six chapitres. À l'époque, vous n'aviez que deux possibilités : hausser les épaules, ou admirer quelqu'un d'autre. Cette fois, c'est à vous.

### Planter le décor

Comme au chapitre précédent, il faut d'abord que l'incident ait lieu. Voici un programme à déposer sur `PC-ADMIN`. Tapez-le sans trop le lire, pour garder un peu de suspense :

```console
root@pc-admin:~/autorite# useradd -m neveu
root@pc-admin:~/autorite# mkdir /home/neveu/photos
root@pc-admin:~/autorite# touch /home/neveu/photos/moka.jpg
root@pc-admin:~/autorite# cat > /usr/local/bin/copie-photos <<'FIN'
#!/bin/bash
sshpass -p cafe scp -o StrictHostKeyChecking=no /home/neveu/photos/*.jpg admin@srv-web:
FIN
root@pc-admin:~/autorite# chmod +x /usr/local/bin/copie-photos
root@pc-admin:~/autorite# echo '14-53 3 * * 0 neveu /usr/local/bin/copie-photos 2>/dev/null' > /etc/cron.d/copie-photos
```

Puis, dans la nuit de dimanche, à trois heures deux, `R-MIRABELLE` s'éteint. Au même moment, un client insomniaque veut du café :

```console
root@pc-admin:~/autorite# curl -m 5 http://srv-web/
curl: (6) Could not resolve host: srv-web
```

Huit minutes plus tard, le routeur se rallume, sans que personne n'ait touché à rien :

```console
root@pc-admin:~/autorite# curl http://srv-web/
<html><body><h1>Brulerie Mirabelle - la boutique en ligne</h1></body></html>
```

::: info
Vous n'êtes pas obligé d'attendre dimanche ! Éteignez `R-MIRABELLE` avec le bouton d'alimentation du simulateur, patientez quelques minutes, rallumez-le. Puis, sur `PC-ADMIN`, lancez le programme quarante fois : `for i in {1..40}; do /usr/local/bin/copie-photos; done`. Vos heures ne seront pas les miennes, et `yesterday` deviendra `today`, mais l'enquête sera la même.
:::

### Le cahier des charges

Tout se fait depuis `SRV-LOGS`, sauf quand un témoin mérite une visite. Le patron veut savoir :

1. **Quand** la panne a commencé, et combien de temps elle a duré.
2. **Quelle machine** est en cause. Trouvez au moins deux témoins qui l'accusent.
3. **Pourquoi** elle s'est arrêtée. Est-elle tombée, l'a-t-on redémarrée, ou lui a-t-on coupé le courant ?
4. **Sommes-nous attaqués ?** Que sont ces quarante essais, et ont-ils un rapport avec la panne ?
5. **Un rapport** en cinq lignes, avec une preuve et une solution.

*Pistes : `/var/log/cables.log` ne contient que les liens qui tombent et qui remontent (chapitre 14). Un message ne peut pas traverser un routeur éteint : si un témoin se tait, allez le voir chez lui. Sur Cisco, `show version` dit depuis quand l'appareil tourne et comment il a démarré. Devant une série d'essais, regardez l'écart entre deux lignes. Et une adresse désigne une machine, qui tient elle aussi un journal.*

Prenez votre temps. Le café est chaud.

### Correction

#### 1. Quand ?

« Plus rien ne marchait » : cela sent le réseau. Commençons donc par le tiroir des câbles. La variable `nuit` contient la date d'hier, et nous resservira :

```console
root@srv-logs:~/enquete# nuit=$(date -d yesterday +%F)
root@srv-logs:~/enquete# zgrep -h "^$nuit" /var/log/cables.log*
2027-01-17T03:02:11.864+00:00 SW-SERVEURS Interface FastEthernet0/1, changed state to down
2027-01-17T03:10:00.010+00:00 SW-BUREAU Interface FastEthernet0/1, changed state to up
2027-01-17T03:10:00.010+00:00 SW-SERVEURS Interface FastEthernet0/1, changed state to up
2027-01-17T03:10:00.010+00:00 R-MIRABELLE Interface GigabitEthernet0/0, changed state to up
2027-01-17T03:10:00.010+00:00 R-MIRABELLE Interface GigabitEthernet0/1, changed state to up
```

Un premier message à trois heures deux, puis plus rien, puis une rafale à trois heures dix. La panne a duré **huit minutes**. Nous avons déjà répondu à la première question, avec une commande.

#### 2. Quelle machine ?

`SW-SERVEURS` a perdu son port `Fa0/1`. Reprenez le plan du chapitre 2 : au bout de ce câble, il y a `R-MIRABELLE`. Mais un seul témoin ne suffit pas : le coupable pourrait être le câble, ou le commutateur lui-même.

::: question
Et `SW-BUREAU` ? Il est branché au même routeur. Il annonce que son port remonte, mais jamais qu'il est tombé. Aurait-il oublié ?
:::

Non. Il l'a bien écrit, mais son message devait traverser le routeur pour atteindre `SRV-LOGS`, et le routeur venait de s'éteindre. Allons lire son tampon, chez lui :

```ios
SW-BUREAU#enable
SW-BUREAU#show logging | include 0/1,
*Jan  4 08:05:00.000: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to up
*Jan  4 08:05:00.000: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to up
Jan 17 03:02:11.864: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to down
Jan 17 03:02:11.864: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to down
Jan 17 03:10:00.010: %LINK-3-UPDOWN: Interface FastEthernet0/1, changed state to up
Jan 17 03:10:00.010: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to up
```

Trois heures deux, lui aussi. Deux commutateurs, deux câbles, deux pièces différentes, la même seconde. La seule chose qu'ils partagent est le routeur. Le voilà, notre suspect.

::: remember
Quand plusieurs machines se plaignent au même instant, cherchez ce qu'elles ont en commun.
:::

#### 3. Pourquoi ?

Écoutons le suspect :

```console
root@srv-logs:~/enquete# zgrep -h "^${nuit}T03" /var/log/machines/R-MIRABELLE/messages.log* | cut -c12-140
03:10:00.010+00:00 R-MIRABELLE notice %SYS-5-CONFIG_I: Configured from memory by console
03:10:00.010+00:00 R-MIRABELLE notice %SYS-5-RESTART: System restarted --#012Cisco IOS Software, C2900 Software (C2900-UNIVERSALK
03:10:00.010+00:00 R-MIRABELLE notice %LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down
03:10:00.010+00:00 R-MIRABELLE err %LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up
03:10:00.010+00:00 R-MIRABELLE notice %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up
03:10:00.010+00:00 R-MIRABELLE err %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
03:10:00.010+00:00 R-MIRABELLE notice %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up
```

Regardez ce qui **manque** : pas un mot avant trois heures dix. Un routeur que l'on arrête proprement a le temps de le dire. Celui-ci s'est tu d'un coup. À trois heures dix, il relit sa configuration (`CONFIG_I`), annonce qu'il vient de démarrer (`RESTART`), et ses interfaces montent. Demandons-lui comment :

```ios
R-MIRABELLE>enable
R-MIRABELLE#show version | include uptime|System
ROM: System Bootstrap, Version 15.0(1r)M15
R-MIRABELLE uptime is 1 day, 4 hours, 55 minutes
System returned to ROM by power-on
System restarted at 03:10:00 UTC Sun Jan 17 2027
System image file is "flash:c2900-universalk9-mz.SPA.157-3.M5.bin"
```

`power-on` ! Après la commande `reload`, on lirait `reload` à cet endroit. Ici, le routeur a démarré parce que le courant est **revenu**. Donc le courant était parti. Partout ? Interrogeons un voisin :

```ios
SW-SERVEURS#enable
SW-SERVEURS#show version | include uptime|System
SW-SERVEURS uptime is 2 weeks
System returned to ROM by power-on
System restarted at 08:04:59 UTC Mon Jan 4 2027
System image file is "flash:c3560-ipservicesk9-mz.122-55.SE12.bin"
System serial number            : FOC1235X78Z
```

`SW-SERVEURS` tourne depuis plus d'une semaine : lui n'a rien senti. Ce n'est pas le quartier qui a été plongé dans le noir, c'est **une prise**.

Ici, les journaux ont dit tout ce qu'ils savaient. Il reste à se lever, à marcher jusqu'au placard, et à regarder. Le routeur est branché sur une multiprise, à hauteur de genou. Et le planning punaisé sur la porte indique que l'équipe de ménage passe le dimanche, dès trois heures, avant l'ouverture de l'atelier. Un aspirateur a besoin d'une prise, lui aussi.

#### 4. Sommes-nous attaqués ?

Quarante refus en pleine nuit, cela fait peur. Comptons, regardons le début et la fin, et vérifions tout de suite que personne n'est entré :

```console
root@srv-logs:~/enquete# cd /var/log/machines
root@srv-logs:/var/log/machines# zgrep -h "^${nuit}T03" srv-web/messages.log* | grep 'Failed password' | wc -l
40
root@srv-logs:/var/log/machines# zgrep -h "^${nuit}T03" srv-web/messages.log* | grep 'Failed password' | cut -c12-19,33- | sed -n '1,3p;$p'
03:14:00 srv-web info sshd[1455]: Failed password for invalid user admin from 192.168.10.20 port 60492 ssh2
03:15:00 srv-web info sshd[1456]: Failed password for invalid user admin from 192.168.10.20 port 47488 ssh2
03:16:00 srv-web info sshd[1457]: Failed password for invalid user admin from 192.168.10.20 port 40422 ssh2
03:53:00 srv-web info sshd[1497]: Failed password for invalid user admin from 192.168.10.20 port 33860 ssh2
root@srv-logs:/var/log/machines# zgrep -h "^${nuit}T03" srv-web/messages.log* | grep -c Accepted
0
```

Quarante essais, aucun succès. Observez maintenant le rythme : quatorze, quinze, seize… un essai par minute, à la seconde près. Un pirate essaie des milliers de mots de passe, aussi vite qu'il le peut. Un humain hésite. Une telle régularité, nous l'avons déjà vue : c'est celle de `cron`.

L'adresse est `192.168.10.20`, celle de `PC-ADMIN`. Que raconte-t-il, à la même minute ?

```console
root@srv-logs:/var/log/machines# zgrep -h "^${nuit}T03:14" pc-admin/messages.log* | grep CRON | cut -c12-19,33-
03:14:00 pc-admin info CRON[1446]: pam_unix(cron:session): session opened for user neveu(uid=1001) by (uid=0)
03:14:00 pc-admin info CRON[1447]: (neveu) CMD (/usr/local/bin/copie-photos 2>/dev/null)
03:14:00 pc-admin info CRON[1446]: pam_unix(cron:session): session closed for user neveu
```

Un nom, un programme. Il ne reste qu'à l'ouvrir :

```console
root@pc-admin:~/autorite# cat /etc/cron.d/copie-photos /usr/local/bin/copie-photos
14-53 3 * * 0 neveu /usr/local/bin/copie-photos 2>/dev/null
#!/bin/bash
sshpass -p cafe scp -o StrictHostKeyChecking=no /home/neveu/photos/*.jpg admin@srv-web:
```

Le grand pirate voulait mettre ses photos de café sur la boutique, une fois par semaine, avec un compte qui n'existe pas. L'option `2>/dev/null` jetait les messages d'erreur : il n'a jamais su que rien ne marchait.

Et le rapport avec la panne ? Il n'y en a **aucun**. Les essais commencent douze minutes après la coupure, et quatre minutes après le retour du courant. Un routeur ne s'éteint pas à cause d'un mot de passe essayé plus tard.

::: warning
Deux événements proches dans le temps ne sont pas forcément liés. C'est le piège préféré des enquêteurs pressés. Avant d'écrire « à cause de », vérifiez l'ordre, puis cherchez le mécanisme : *comment* l'un aurait-il provoqué l'autre ?
:::

Retirons cette tâche, et promettons au neveu un vrai dossier partagé pour ses photos :

```console
root@pc-admin:~/autorite# rm /etc/cron.d/copie-photos
```

#### 5. Le rapport

| | |
|---|---|
| **Quoi** | La boutique et les bureaux ont été coupés du réseau pendant huit minutes. |
| **Quand** | Dimanche, de 3 h 02 à 3 h 10. |
| **Pourquoi** | `R-MIRABELLE` a perdu le courant. Sa prise est à portée d'aspirateur. |
| **Preuve** | Les deux commutateurs perdent le routeur à la même seconde ; il redémarre en `power-on` ; ses voisins, eux, n'ont pas redémarré. |
| **Solution** | Un onduleur, une prise réservée dans un placard fermé, et un mot à l'équipe de ménage. |

Un **onduleur** est une grosse batterie : si l'on débranche la prise, il nourrit le routeur pendant plusieurs minutes. Quant aux quarante essais, une ligne de plus suffit : un programme interne mal réglé, corrigé, sans intrusion.

Est-ce que ça va recommencer ? Oui, dimanche prochain, si personne ne fait rien. Non, si le patron achète l'onduleur. Voilà ce qu'il voulait entendre : une explication, une preuve et une solution.

### Pour aller plus loin

Voici de quoi continuer, si vous en avez envie :

- **recommencer avec d'autres pannes.** Débranchez un câble, arrêtez un service, remplissez un disque, puis demandez à quelqu'un d'autre d'enquêter ;
- **donner une interface à vos journaux.** Des outils comme Grafana Loki, Graylog ou la suite Elastic reçoivent des messages syslog, les indexent et les affichent en graphiques. Vous savez déjà ce qu'ils font sous le capot : recevoir, trier, chercher, alerter ;
- **relire la RFC 5424.** Elle vous aurait paru illisible au premier chapitre. Essayez maintenant.

::: summary
- On commence par l'heure, puis on cherche ce que les témoins ont en commun.
- Un silence est un indice : un message ne traverse pas un routeur éteint.
- `show version` distingue un redémarrage demandé (`reload`) d'un retour du courant (`power-on`).
- La régularité d'une horloge trahit un programme.
- Se suivre n'est pas se causer : on vérifie l'ordre, puis le mécanisme.
- Une bonne enquête finit par une explication, une preuve et une solution.
:::

Le patron relit vos cinq lignes, deux fois. Il pose l'une des deux tasses devant vous.

« Donc, plus jamais on ne se demandera ce qui s'est passé ? »

Au premier jour, c'était votre mission. Vous étiez parti de zéro, avec huit machines qui parlaient chacune dans leur coin et personne pour les écouter. Elles parlent maintenant toutes au même endroit, à la même heure, sous enveloppe, bien rangées. Et surtout, quelqu'un sait les lire.

Vous êtes la personne du second scénario.

Buvez votre café, il va refroidir.

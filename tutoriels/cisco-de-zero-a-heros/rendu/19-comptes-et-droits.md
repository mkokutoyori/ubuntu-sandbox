## Un nom, des droits : comptes, niveaux et vues

« Je ne veux pas le mot de passe, dit Firmin. Je veux juste savoir, la nuit, si c'est la machine qui est tombée ou si c'est moi qui m'inquiète. »

Demande raisonnable. Aujourd'hui, vous n'avez que deux réponses à lui offrir : rien, ou *tout*.

### Seize étages

IOS range ses commandes sur seize niveaux. Le 1 regarde un peu, le 15 fait tout, et entre les deux, il n'y a… rien : c'est à vous de meubler les étages. Donnons à Firmin le cinquième, et descendons-y deux commandes :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#username firmin privilege 5 secret Lanterne-5
R-ORVALLE(config)#privilege exec level 5 show logging
R-ORVALLE(config)#privilege exec level 5 clear counters
R-ORVALLE(config)#end
*Jan  4 07:44:06.228: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ssh firmin@10.1.100.2
(firmin@10.1.100.2) Password:
Musee des Automates - acces reserve au personnel autorise
R-ORVALLE#show privilege
Current privilege level is 5
R-ORVALLE#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         203.0.113.2     YES manual up                    up
GigabitEthernet0/1         10.1.100.2      YES manual up                    up
GigabitEthernet0/2         10.0.0.1        YES manual up                    up
R-ORVALLE#configure terminal
          ^
% Invalid input detected at '^' marker.
R-ORVALLE#show running-config
               ^
% Invalid input detected at '^' marker.
R-ORVALLE#exit
Connection closed.
Connection to 10.1.100.2 closed.
```

Firmin voit l'état des interfaces, ne peut rien configurer, et ne lit pas la configuration. C'est déjà bien mieux qu'un mot de passe partagé.

::: warning
Le piège des niveaux : ils sont **empilés**. Descendre une commande au niveau 5, c'est la donner à tous ceux du 5, mais aussi du 6, du 7… Et descendre une commande de plusieurs mots déplace parfois toute la branche avec elle. Avec deux profils, cela va. Avec cinq, on ne sait plus qui a droit à quoi.
:::

### Des vues, sur mesure

L'outil fait pour cela s'appelle une **vue** (*parser view*). Au lieu d'empiler, on écrit une liste : ce profil voit **ces** commandes, et aucune autre. Les vues demandent d'allumer d'abord le nouveau système d'identification, **AAA** :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#aaa new-model
R-ORVALLE(config)#aaa authentication login default local
R-ORVALLE(config)#aaa authorization exec default local
R-ORVALLE(config)#end
*Jan  4 07:44:06.230: %SYS-5-CONFIG_I: Configured from console by console
```

- `aaa new-model` active le système (nous l'explorerons au prochain chapitre) ;
- `aaa authentication login default local` : « qui êtes-vous ? », réponse dans la liste locale ;
- `aaa authorization exec default local` : « qu'avez-vous le droit de faire ? », au même endroit.

::: warning
`aaa new-model` change **immédiatement** la façon d'entrer, sur toutes les lignes. Créez votre compte d'abord, gardez une session ouverte pendant que vous essayez dans une autre, et n'enregistrez qu'après avoir réussi à vous reconnecter. Beaucoup de gens ont scié cette branche-là.
:::

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#parser view RONDE
R-ORVALLE(config-view)#secret Ronde-de-Nuit-7
R-ORVALLE(config-view)#commands exec include show ip interface brief
R-ORVALLE(config-view)#commands exec include show interfaces
R-ORVALLE(config-view)#commands exec include all show logging
R-ORVALLE(config-view)#commands exec include ping
R-ORVALLE(config-view)#exit
R-ORVALLE(config)#no username firmin
R-ORVALLE(config)#username firmin view RONDE secret Lanterne-5
R-ORVALLE(config)#no privilege exec level 5 show logging
R-ORVALLE(config)#no privilege exec level 5 clear counters
R-ORVALLE(config)#end
*Jan  4 07:44:06.230: %SYS-5-CONFIG_I: Configured from console by console
```

`commands exec include all show logging` : le mot `all` ajoute tout ce qui peut suivre. Sans lui, seule la forme exacte est admise. Et nous avons effacé l'ancien compte et ses niveaux : deux systèmes pour une même question, c'est un de trop.

```console
root@pc-reseau:~# ssh firmin@10.1.100.2
(firmin@10.1.100.2) Password:
Musee des Automates - acces reserve au personnel autorise
R-ORVALLE#show parser view
Current view is 'RONDE'
R-ORVALLE#show ip interface brief
Interface                  IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0         203.0.113.2     YES manual up                    up
GigabitEthernet0/1         10.1.100.2      YES manual up                    up
GigabitEthernet0/2         10.0.0.1        YES manual up                    up
R-ORVALLE#show running-config
               ^
% Invalid input detected at '^' marker.
R-ORVALLE#exit
Connection closed.
Connection to 10.1.100.2 closed.
```

`show running-config` n'est pas *interdite* à Firmin : pour lui, elle **n'existe pas**. Le `?` ne la lui montrerait même pas.

```ios
R-ORVALLE#show running-config | section parser view
parser view RONDE
 secret 5 $1$b7e09034$eCyihl6FfNE6U2YYJ78cO/
 commands exec include show ip interface brief
 commands exec include show interfaces
 commands exec include all show logging
 commands exec include ping
 exit
!
R-ORVALLE#show running-config | include ^username
username adminreseau privilege 15 secret 5 $1$a5643129$GqT9EHFcGN4YkTfiQqZgL.
username firmin view RONDE secret 5 $1$40cf34b3$h8YtQ3P47yDbrS2FoRSIN/
```

### De meilleures empreintes

Regardez le `5` devant les secrets. C'est la vieille empreinte MD5 du chapitre 4. Votre routeur sait faire mieux :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#username adminreseau privilege 15 algorithm-type scrypt secret Ressort-1902
R-ORVALLE(config)#enable algorithm-type scrypt secret Automate-1874
R-ORVALLE(config)#end
*Jan  4 07:44:06.233: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE#show running-config | include secret
enable secret 9 $9$cb3be3919c3c4a$Q4kr6q8ggFkRpRQ.1.96HST2JscfzG19VFqLqqqk9EE
 secret 5 $1$b7e09034$eCyihl6FfNE6U2YYJ78cO/
username adminreseau privilege 15 secret 9 $9$117ee33760db2e$uS4g2pvopiPP5y1ujvna01uM.amI2r0qmcLdwQA6xNU
username firmin view RONDE secret 5 $1$40cf34b3$h8YtQ3P47yDbrS2FoRSIN/
```

Le type `9` (*scrypt*) est **lent et gourmand exprès**. Pour vous, qui tapez un mot de passe par jour, la différence est invisible. Pour quelqu'un qui en essaie des milliards sur une configuration volée, elle est décourageante.

```console
root@pc-reseau:~# ssh 10.1.100.2 show privilege
(adminreseau@10.1.100.2) Password:
Current privilege level is 15
```

::: info
Tous les équipements ne le connaissent pas. Nos commutateurs, plus anciens, en restent au type 5, et cela aussi se note sur la liste des dettes. Un secret long compense en partie une empreinte faible.
:::

### Refuser les mauvais mots de passe

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#security passwords min-length 10
R-ORVALLE(config)#end
*Jan  4 07:44:06.234: %SYS-5-CONFIG_I: Configured from console by console
```

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#username nour secret 1234
Password too short - must be at least 10 characters. Password configuration failed
R-ORVALLE(config)#end
*Jan  4 07:44:06.234: %SYS-5-CONFIG_I: Configured from console by console
```

`1234` n'entrera pas. La règle vaut pour les **nouveaux** mots de passe : les anciens restent, il faut les changer.

::: remember
Un compte par personne, et le strict nécessaire dans chaque compte. Le jour où quelqu'un part, on supprime **un** nom, au lieu de changer un mot de passe que six personnes connaissent.
:::

### Exercice

Faites la même chose sur `R-SECOURS` : empreintes de type 9, AAA, et une vue `RONDE` qui permette à Firmin de voir les interfaces **et** l'état de la doublure (`show standby`), et rien d'autre. Vérifiez depuis `PC-RESEAU`.

::: info
**Correction.**

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#security passwords min-length 10
R-SECOURS(config)#username adminreseau privilege 15 algorithm-type scrypt secret Ressort-1902
R-SECOURS(config)#enable algorithm-type scrypt secret Automate-1874
R-SECOURS(config)#aaa new-model
R-SECOURS(config)#aaa authentication login default local
R-SECOURS(config)#aaa authorization exec default local
R-SECOURS(config)#parser view RONDE
R-SECOURS(config-view)#secret Ronde-de-Nuit-7
R-SECOURS(config-view)#commands exec include show ip interface brief
R-SECOURS(config-view)#commands exec include show standby
R-SECOURS(config-view)#exit
R-SECOURS(config)#username firmin view RONDE secret Lanterne-5
R-SECOURS(config)#end
*Jan  4 07:44:06.234: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ssh firmin@10.1.100.3
Warning: Permanently added '10.1.100.3' (RSA) to the list of known hosts.
(firmin@10.1.100.3) Password:
Musee des Automates - acces reserve au personnel autorise
R-SECOURS#show standby
GigabitEthernet0/1 - Group 1
  State is Standby
    2 state changes, last state change 00:01:02
  Virtual IP address is 10.1.100.6
  Active virtual MAC address is 0000.0c07.ac01 (MAC Not In Use)
    Local virtual MAC address is 0000.0c07.ac01 (v1 default)
  Hello time 3 sec, hold time 10 sec
  Preemption enabled
  Active router is 10.1.100.2, priority 110 (expires in 7.683 sec)
  Standby router is local
  Priority 100 (configured 100)
  Group name is "hsrp-Gi0/1-1" (default)
R-SECOURS#show interfaces
               ^
% Invalid input detected at '^' marker.
R-SECOURS#exit
Connection closed.
Connection to 10.1.100.3 closed.
```

`show interfaces` est refusée : nous ne l'avons pas écrite dans *cette* vue. Une vue ne devine pas, et c'est sa plus grande qualité.
:::

### En résumé

- Un mot de passe partagé ne désigne personne ; un compte par personne, si.
- Les niveaux de privilège s'empilent ; les **vues** listent exactement ce qui est permis.
- `aaa new-model` d'abord, compte créé, session de secours ouverte.
- `algorithm-type scrypt` partout où l'équipement le connaît.
- `security passwords min-length` refuse les mots de passe trop courts.

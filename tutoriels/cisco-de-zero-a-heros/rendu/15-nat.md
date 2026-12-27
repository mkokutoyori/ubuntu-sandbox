## La porte sur le monde : NAT

« Alors ? » demande Nour, son téléphone à la main.

Souvenez-vous du chapitre 6. L'aller vers Internet marchait, le retour n'avait pas de chemin, parce que l'opérateur ne sait pas où se trouvent nos adresses privées. Et il ne le saura jamais.

### Changer l'expéditeur

Le remède : au moment où un paquet sort du musée, `R-ORVALLE` remplace l'adresse de l'expéditeur par la sienne, `203.0.113.2`, que l'opérateur connaît. Et il note l'échange dans un carnet, pour pouvoir faire l'opération inverse quand la réponse arrivera. C'est la **traduction d'adresses**, le **NAT** (*Network Address Translation*).

::: question
Mais si tout le musée sort avec la même adresse, comment sait-il à qui rendre chaque réponse ?
:::

Grâce aux **ports**. Chaque conversation porte un numéro de port côté client, tiré au hasard. Le routeur note : « le port 50001, c'est `10.1.10.11` ; le port 38000, c'est `10.1.99.10` ». Si deux postes tirent par malchance le même numéro, il en change un. Plus de soixante mille conversations tiennent ainsi derrière une unique adresse. Cisco appelle cela **PAT**, ou *overload* : la surcharge d'une adresse.

<figure><img src="figures/nat.svg" alt="Le routeur remplace l'adresse privée de l'expéditeur par l'adresse publique et note l'échange"/><figcaption>L'adresse change, le port sert de ticket de vestiaire</figcaption></figure>

### Trois ingrédients

Un, dire de quel côté est le dedans, et de quel côté le dehors :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#interface GigabitEthernet0/1
R-ORVALLE(config-if)#ip nat inside
R-ORVALLE(config-if)#interface GigabitEthernet0/0
R-ORVALLE(config-if)#ip nat outside
R-ORVALLE(config-if)#end
*Jan  4 07:36:57.006: %SYS-5-CONFIG_I: Configured from console by console
```

Deux, dire **qui** a droit à la traduction ; trois, dire **en quoi** on traduit :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#access-list 1 permit 10.1.0.0 0.0.255.255
R-ORVALLE(config)#ip nat inside source list 1 interface GigabitEthernet0/0 overload
R-ORVALLE(config)#end
*Jan  4 07:36:57.006: %SYS-5-CONFIG_I: Configured from console by console
```

- `access-list 1 permit 10.1.0.0 0.0.255.255` : une liste qui désigne tout ce qui commence par `10.1`. (Le masque générique, encore lui.) Ici, elle ne *bloque* rien : elle sert seulement à désigner ;
- `ip nat inside source list 1 interface GigabitEthernet0/0 overload` : « traduis la source de ceux que la liste 1 désigne, en l'adresse de cette interface, en la partageant ».

```powershell
PS C:\Users\Administrator> curl.exe -s http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
```

Nour lâche son téléphone. Littéralement : il faudra changer la vitre.

### Lire le carnet

```console
root@pc-reseau:~# curl -s http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
root@pc-reseau:~# ping -c 2 198.51.100.10
PING 198.51.100.10 (198.51.100.10) 56(84) bytes of data.
64 bytes from 198.51.100.10: icmp_seq=1 ttl=61 time=0.048 ms
64 bytes from 198.51.100.10: icmp_seq=2 ttl=61 time=0.048 ms

--- 198.51.100.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.048/0.048/0.048/0.000 ms
```

```ios
R-ORVALLE#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
tcp  203.0.113.2:49153      10.1.10.11:49153       198.51.100.10:80       198.51.100.10:80
tcp  203.0.113.2:37334      10.1.99.10:37334       198.51.100.10:80       198.51.100.10:80
icmp 203.0.113.2:12         10.1.99.10:12          198.51.100.10:12       198.51.100.10:12
```

Quatre colonnes au vocabulaire déroutant, qui devient simple avec deux questions. *Inside* ou *outside* : on parle de **qui**, l'un des nôtres ou quelqu'un du dehors ? *Local* ou *global* : vu **d'où**, de l'intérieur ou de l'extérieur ?

| Colonne | En clair |
|---|---|
| `Inside local` | l'un des nôtres, tel que nous le connaissons : `10.1.10.11` |
| `Inside global` | le même, tel que le monde le voit : `203.0.113.2` |
| `Outside local` / `Outside global` | le correspondant du dehors ; les deux sont ici identiques |

Et vu du correspondant ? Sur `SRV-INTERNET`, on lit le journal du site web :

```console
root@srv-internet:~# tail -n 2 /var/log/nginx/access.log
203.0.113.2 - - [04/Jan/2027:07:36:57 +0000] "GET / HTTP/1.1" 200 72 "-" "curl/8.5.0"
203.0.113.2 - - [04/Jan/2027:07:36:57 +0000] "GET / HTTP/1.1" 200 72 "-" "curl/8.5.0"
```

Une seule adresse, pour Nour comme pour vous. De là-bas, le musée ressemble à une seule personne très bavarde.

::: warning
C'est commode, et c'est un problème le jour où l'opérateur vous écrit : « votre adresse a attaqué quelqu'un hier à 14 h 12 ». *Lequel* d'entre vous ? Le carnet du NAT se vide tout seul au bout de quelques minutes, ou de quelques heures. Seul un **journal** gardé ailleurs peut répondre. Ce sera le chapitre 22.
:::

::: question
Personne du dehors ne peut donc plus nous joindre. Le NAT est une protection ?
:::

C'est un effet secondaire agréable, pas une serrure. Un paquet qui arrive du dehors sans correspondre à une ligne du carnet n'est pas livré à un poste, c'est vrai. Mais le **routeur lui-même** est toujours joignable, et toute conversation lancée de l'intérieur, y compris par un logiciel malveillant, ouvre une ligne dans le carnet, donc un chemin de retour. Le vrai travail de filtrage, c'est le pare-feu du chapitre 32.

### Et les Réserves ?

`PC-RESERVES` n'a pas été invité : son réseau, `10.2.0.0/24`, n'est pas dans la liste 1, et `R-RESERVES` ne traduit rien. Ce n'est pas un oubli. Ce poste tient un inventaire ; il n'a aucune raison de naviguer sur Internet, et un ordinateur qui ne sort pas est un ordinateur qui ramène moins de choses à la maison.

::: remember
La bonne question n'est pas « pourquoi le bloquer ? » mais « **a-t-il besoin d'y aller ?** ». On n'ouvre que ce qui sert. C'est le principe du **moindre privilège**, et il vaut pour les adresses comme pour les gens.
:::

::: error
**Le routeur joint Internet, les postes non.** Vérifiez les trois ingrédients dans l'ordre : `ip nat inside` et `outside` sur les bonnes interfaces (l'inversion est un classique), la liste qui désigne bien *ce* réseau, le mot `overload`. Sans lui, un seul poste à la fois peut sortir, ce qui donne une panne charmante : « ça marche, mais seulement pour le premier arrivé le matin ».
:::

### Exercice

Allez voir la *Gazette des Musées* depuis `PC-VISITEUR`, puis retrouvez **sa** ligne, et la sienne seule, dans le carnet de `R-ORVALLE`.

::: info
**Correction.**

```console
root@pc-visiteur:~# curl -s http://198.51.100.10/
<html><body><h1>Gazette des Musees - edition du jour</h1></body></html>
```

```ios
R-ORVALLE#show ip nat translations | include 10.1.40
tcp  203.0.113.2:55138      10.1.40.11:55138       198.51.100.10:80       198.51.100.10:80
```
:::

### En résumé

- Les adresses privées n'ont pas de chemin de retour sur Internet : on les remplace à la sortie.
- `ip nat inside`, `ip nat outside`, une liste qui désigne, et `ip nat inside source list … interface … overload`.
- *Inside/outside* : de qui l'on parle. *Local/global* : d'où l'on regarde.
- Tout le musée apparaît sous une seule adresse : garder des journaux devient indispensable.
- Le NAT n'est pas un pare-feu.

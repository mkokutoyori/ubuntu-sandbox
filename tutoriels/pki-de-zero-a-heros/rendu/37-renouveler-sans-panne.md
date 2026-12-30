## Renouveler sans panne

Nous avons un guichet qui signe tout seul. Reste l'autre moitié du travail, celle qui réveille les gens la nuit : **installer** le nouveau certificat sans casser l'ancien.

Un bon robot de renouvellement ressemble à un bon couvreur. Il ne retire pas les vieilles tuiles avant d'avoir les neuves en main.

### Quand ?

Au **tiers restant** de la vie. Un certificat de trente jours se renouvelle vers le vingtième. Un certificat de quatre-vingt-dix jours, vers le soixantième.

::: question
Pourquoi si tôt ? On gaspille dix jours !
:::

On ne gaspille rien : ces dix jours sont votre droit à l'erreur. Si le guichet est en panne le vingtième jour, le robot réessaiera le lendemain, puis le surlendemain. Aucune cliente ne verra rien. Un renouvellement fait la veille n'a droit qu'à un seul essai.

### Le script

```console
root@srv-web:~/robot# cat > /usr/local/sbin/renouveler <<'FIN'
#!/bin/bash
set -e -o pipefail
umask 077
court=$1; nom=$1.combelune.example; atelier=$(mktemp -d)
guichet() { ssh -o BatchMode=yes -i /root/.ssh/robot root@srv-ac.combelune.example "$@"; }
cd $atelier
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout cle \
  -subj "/C=FR/O=Fruitiere de Combelune/CN=$nom" -addext "subjectAltName=DNS:$nom" -out demande 2> /dev/null
jeton=$(guichet defi $nom)
defi=/var/www/defis/.well-known/acme-challenge/$jeton
printf %s "$jeton.$(cat /root/robot/empreinte)" > $defi; chmod 644 $defi
guichet signer $nom < demande > complet || { rm $defi; echo "$court : on garde l'ancien" >&2; exit 1; }
rm $defi
openssl verify -CAfile /etc/nginx/tls/chaine-clients.pem complet > /dev/null
cmp <(openssl pkey -in cle -pubout) <(openssl x509 -in complet -noout -pubkey)
cd /etc/nginx/tls
cp $court.key $court.key.avant; cp $court-complet.crt $court-complet.crt.avant
cat $atelier/cle > $court.key; cat $atelier/complet > $court-complet.crt
if ! nginx -t 2> /dev/null; then
  mv $court.key.avant $court.key; mv $court-complet.crt.avant $court-complet.crt
  echo "$court : nginx refuse, retour en arriere" >&2; exit 1
fi
systemctl reload nginx
rm -r $atelier
echo "$court : $(openssl x509 -in $court-complet.crt -noout -enddate)"
FIN
root@srv-web:~/robot# chmod 700 /usr/local/sbin/renouveler
```

Lisez-le comme une suite de promesses :

1. **Une clé neuve à chaque fois.** Si l'ancienne avait fui sans qu'on le sache, la fuite s'arrête aujourd'hui.
2. **Tout se passe à l'écart**, dans un dossier temporaire. Pendant ce temps, Nginx sert l'ancien certificat.
3. **On vérifie avant d'installer** : la chaîne remonte-t-elle bien à une racine connue ? La clé et le certificat vont-ils ensemble ? C'est la sixième panne du chapitre 22, attrapée avant d'exister.
4. **On garde l'ancien** sous le nom `.avant`.
5. **`nginx -t` a le dernier mot.** S'il refuse, on remet l'ancien et on sort en erreur.
6. **`reload`, pas `restart`.** Les clientes en train de payer ne sont pas coupées.

La ligne `set -e -o pipefail` arrête tout à la première commande qui échoue. Sans elle, un script court joyeusement vers la catastrophe.

### Avant

Depuis le poste de la cliente :

```console
root@pc-client:~/achats# vu() { openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout "$@"; }
root@pc-client:~/achats# vu -serial -enddate
serial=716AFC8321A187285EBEE99FAA82304E04C06468
notAfter=Apr  5 08:00:03 2027 GMT
```

### Le renouvellement

```console
root@srv-web:~/robot# renouveler boutique && renouveler artisans
boutique : notAfter=Feb  4 17:07:27 2027 GMT
artisans : notAfter=Feb  4 17:07:28 2027 GMT
```

### Après

```console
root@pc-client:~/achats# vu -serial -enddate
serial=60FE7E4E9D80086E9EBE8E32A77FE8E2C13DBA72
notAfter=Feb  4 17:07:27 2027 GMT
root@pc-client:~/achats# curl -s https://boutique.combelune.example/ | head -n 3
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
```

Un autre numéro de série, une autre date, et la boutique n'a pas cligné des yeux. La cliente n'a rien vu. **C'est le plus beau compliment qu'une PKI puisse recevoir.**

### Le jour où cela rate

Un robot qui marche quand tout va bien ne prouve rien. Fermons le guichet :

```console
root@srv-ac:~/emettrice# systemctl stop ssh.socket ssh.service 2> /dev/null; systemctl is-active ssh
inactive
```

```console
root@srv-web:~/robot# renouveler boutique; echo "code $?"
ssh: connect to host srv-ac.combelune.example port 22: Connection refused
code 255
root@srv-web:~/robot# openssl x509 -in /etc/nginx/tls/boutique-complet.crt -noout -enddate
notAfter=Feb  4 17:07:27 2027 GMT
```

Le script s'arrête, dit pourquoi, rend un code d'erreur, et n'a **touché à rien** : le certificat en place est toujours le bon. Rouvrons :

```console
root@srv-ac:~/emettrice# systemctl start ssh; systemctl is-active ssh
active
```

### Le rendez-vous

```console
root@srv-web:~/robot# cat > /etc/cron.d/renouveler <<'FIN'
17 3 * * * root for s in boutique artisans; do openssl x509 -in /etc/nginx/tls/$s-complet.crt -noout -checkend 864000 > /dev/null || renouveler $s; done 2>&1 | logger -t renouveler
FIN
root@srv-web:~/robot# sed -i '1i PATH=/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin' /etc/cron.d/renouveler
root@srv-web:~/robot# chmod 644 /etc/cron.d/renouveler
root@srv-web:~/robot# cat /etc/cron.d/renouveler
PATH=/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin
17 3 * * * root for s in boutique artisans; do openssl x509 -in /etc/nginx/tls/$s-complet.crt -noout -checkend 864000 > /dev/null || renouveler $s; done 2>&1 | logger -t renouveler
```

Le robot se lève **toutes les nuits**, mais ne travaille que s'il reste moins de dix jours (864 000 secondes) : c'est notre tiers de vie, vérifié par le `-checkend` du chapitre 35. Le guichet est en panne cette nuit-là ? Il recommence la nuit suivante, et il a dix essais devant lui. Trois heures dix-sept, plutôt que trois heures pile : si tous les robots du monde sonnaient à l'heure ronde, les guichets s'effondreraient. Tout part au journal, et le veilleur du chapitre 35 regarde le résultat **de l'extérieur**. Le robot et son contrôleur ne sont pas la même personne.

### N'oublions pas le répondeur

Le certificat OCSP, lui, vit sur `SRV-AC`, et mourait le premier. On le renouvelle avec la même clé, et on redémarre le service :

```console
root@srv-ac:~/emettrice# openssl req -new -key private/ocsp.key -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1' -out ocsp.csr
root@srv-ac:~/emettrice# openssl ca -config emettrice.cnf -extensions repondeur -days 90 -passin file:private/phrase -in ocsp.csr -out ocsp.crt -notext -batch 2>&1 | tail -n 1
Database updated
root@srv-ac:~/emettrice# systemctl restart ocsp-e1
root@srv-ac:~/emettrice# veilleur 25
nextUpdate=Jan 12 17:02:10 2027 GMT
```

Le veilleur, réglé à vingt-cinq jours, n'a plus rien à dire.

Reste le rendez-vous de sept heures, toujours réglé à quarante-cinq jours. Avec des certificats qui en vivent trente, il sonnerait **tous les matins**, et au bout d'une semaine personne ne le lirait plus. Appliquons la règle du sixième, soit cinq jours :

```console
root@srv-ac:~/emettrice# sed -i 's/veilleur 45/veilleur 5/' /etc/cron.d/veilleur
root@srv-ac:~/emettrice# cat /etc/cron.d/veilleur
0 7 * * * root /usr/local/sbin/veilleur 5 | logger -t certificats
root@srv-ac:~/emettrice# veilleur 5
nextUpdate=Jan 12 17:02:10 2027 GMT
```

Silence, donc, tant que le robot fait son travail. Si le veilleur parle, c'est que cinq nuits de suite ont échoué, et qu'un humain doit s'en mêler aujourd'hui. (Un seuil unique reste grossier : le répondeur, qui vit quatre-vingt-dix jours, mériterait quinze jours d'avance. Un vrai outil de supervision donne à chacun le sien.)

::: question
« La même clé » ? Vous venez d'écrire qu'il en fallait une neuve à chaque fois !
:::

Bien vu. Pour un serveur exposé à tout Internet, une clé neuve est la bonne habitude. Ici, la clé n'a jamais quitté `SRV-AC`, et nous avons fait au plus court. Ce n'est pas interdit : c'est un **choix**, et un choix s'écrit (chapitre 41). Si vous hésitez, prenez la clé neuve.

### Et les autorités elles-mêmes ?

Elles se renouvellent aussi, mais une règle change tout : **une autorité ne peut pas promettre au-delà de sa propre mort**. Un certificat de serveur valable jusqu'en juin, signé par une émettrice qui meurt en avril, meurt en avril.

On remplace donc une émettrice bien avant sa fin :

| Vie de l'émettrice | Que fait-elle ? |
|---|---|
| la plus grande partie | elle signe |
| la dernière durée d'un certificat | elle ne signe plus rien de neuf, mais publie encore ses listes |
| le reste | ses derniers certificats s'éteignent, la suivante a pris le relais |

Pendant quelque temps, **deux émettrices vivent ensemble**. Ce n'est pas un désordre, c'est le plan. Et comme les serveurs envoient leur chaîne complète, les clients n'ont rien à faire. Vous en ferez l'expérience au chapitre 43, en catastrophe.

::: audit
- Quand le dernier renouvellement automatique a-t-il **échoué**, et qu'est-il arrivé ?
- La clé change-t-elle à chaque renouvellement ? Si non, est-ce écrit ?
- Que contient le script si `nginx -t` refuse ?
- La fin de vie de chaque autorité est-elle au calendrier, avec la date de passage de relais ?
:::

::: summary
- On renouvelle au **tiers restant** de la vie, pour pouvoir échouer plusieurs fois.
- Préparer à l'écart, vérifier, garder l'ancien, tester, recharger.
- Un robot se juge le jour où il rate : il ne doit **rien abîmer**.
- Le contrôle est fait par un autre, depuis l'extérieur.
- Une autorité cesse de signer bien avant de mourir, et la suivante est déjà là.
:::

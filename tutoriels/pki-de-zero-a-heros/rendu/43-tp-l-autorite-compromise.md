## TP final : l'autorité est compromise

::: info
Lab de départ : `labs/37-renouvellement.json`, si vous n'avez pas suivi les chapitres précédents d'une traite.
:::

Lundi, 7 h 10. Un message d'une cliente fidèle : « La boutique me demande de payer *ici*, avec un lien bizarre. C'est normal ? Le cadenas est là. »

Vous regardez la boutique. Rien d'anormal.

Vous connaissez la suite de la phrase, n'est-ce pas ? **Ce n'est pas la boutique qu'elle a vue.** Et le cadenas est là.

::: question
À vous de jouer. Avant de lire plus loin, prenez une feuille. Vous avez une autorité, un faussaire et un cadenas valide. Que vérifiez-vous d'abord ? Dans quel ordre agissez-vous ? Qui appelez-vous ? Accordez-vous dix minutes, ce sont les plus utiles du livre.
:::

### Comment on en est arrivé là

Remontons d'une nuit. Comme tous les dimanches, `SRV-AC` a préparé sa sauvegarde :

```console
root@srv-ac:~/emettrice# cd /root
root@srv-ac:~# tar czf - emettrice/emettrice.crt emettrice/private | base64 -w 64
H4sIAAAAAAAAA1O0Kc7MLUkssuOqVipTsjLUUcpNzU1KLSpWsoquVsrNT0lVsjK2
MNFRKs1MUbIy0FFKh9K5JZm5QDlDc0tLQ2MzAwNjIyNjHaWCxJIMJSul1NzUkpKi
zORUfThLL7moRElHqaSyAKhLKS0zJxXIS87PK0nNKwEK6IKAk6u7p5+Cs2tQiKeb
p7NjiCtYNCbP19PTuSLE2dkxuzDdsdzTyTHdM8jRLyCltMI8LMq70qAgtELfpCwi
OS84udw5PdLTOz/KsyrLwNWx3Lc8xMXVB2iCY7a7o2Goq1OGr3NQjmeFR5VjilO6
X5iTY76vW3ZUZUp4jkFieFhlVLBTNhC7JBkZZkaFVxgm5YZWeLg4JsbkQVT7+roa
+JUlhXvlJHmElQJVBkeG+xUAVaWHZrmWe2Qk+/lmJZf7hjga+rqkl/u6OFaFg8Sq
PMuBbghxNICLZjkF+AYWlzsHRrqEBQa6u5Z7uQNNSPN1MgC70zm9PDwoz8swMSKo
ICrCK8fTPSgnJs/TFcnuEIRqx/Ly8EAjy5LI3LDilHDTHE/XsJKoiCCD5NycLKAb
3XxDnIx8nRzdgb6oLHQP9jWxdEx3dXcKLnVycnTMdDTydHRyKXU088tOinAp9jYM
LXd1CXassDTwrCrNzYyIMsjP8DB2zK0KTEyLySsuSMypKnbxzE4Lc0orjqgKzyvN
KfAtC3TT9i8pK8nwMNEvdjJI9HbOzAlOLa8Ms/SM9AlP9E+qMrYMCA0JM8yKyUv3
883JjEoKM/IqtUwMK690TvfydI4yzKsy83cyd3F2MgtxDAaFtkcQ0M1pFq7OLo7u
joEe+kA3O/o6mgB9AfRziku5q5N+eSDQ755OGVmQ2PQINHF1Sw8MrTIq9PEuNg4p
DzbM9ksr96vQTymNLCg3KPHzLPcoj3SJyQsLMshyckovd8t3DC1z8QtLqYhK9c8K
SCkOcg2qsgzJcfEoMY9Iyi8PAqWm8kgnp8BQD8dAV1f/LEcTX5dIoBucnYuBrgp1
c6pydM7ILMhP8Qgq98+0KEt2LynwyUVOI6Y5qe5uJcnuFTk+xl4ZkUY5QDHDSmB6
CDbNSs4LLPcHugjonjQnl8By3yzH8nxns3Qfz8jCRA9gDLrkl/kYOxUlAtUipcnS
qIiMjJi8pAin4qhgy0poGixJznItjTT2KvZ1zHd3dobENDDNujgaZTv6ukc6+wY6
Oyf5ZVuk5BWZJAVkAWPT2CMrMDjVxNQ8OzQ70iczOMk02ChF38TUsyLDItnfzTIr
1CAoJNEnSN/ZLDvDJL0s28IAZEpgUVBxRomhW2ZMXqBbRGlxkIVPYXJVdq5FYb5T
YZqpfkZkWZF2mqO3WXmpC1CwNFjfws8sK80lvTIxMzCxrCA80DYmD5y5Xf1csGR4
pVodWOFjYmJBqPAxNDIzMDTFUvgUFGWWJZak6iPKnZTMIiSziSvYDLEWbDCzEQVc
dmolcQWcq59zUGRAiKuLQkCQZxjQ1wrerpGIos7Jw8Upwik9uzAjO9PdstwAmPgM
yoOzHAtQxcrLgSnSM7+8wCDHI8fJJ9PV2TE93RFU1JVDIt8zydgl0NPLKdCx3CMw
0ivSM8rTMTzUxcnRtdDJycm7xCPK3y0tr6rSzS/LMNIgqCIss9zJ0wNoQnliVUah
vpNpuXZAZHpZZG5EkU+wcVaWkX5SoEtgioGZo2WgV26Er2NkgZtXsqNBuoeXYZm2
QZCXa5lBgGVoQTbQDaahmQbOLsmF3iaZoWaV/pmOlk65LtmpQSaeSbkuFab5liH5
kWn55ukhFqlVGdrJrmUVziEZ2fplga5OhRlmRTF5lYFeYfnaycVhplWF6bk+puH6
OXn63hl5xgV+xmb6eVWmlmFp/olpBn4uIaZOoZFV4UnZTk5epelhKSkhlskmljF5
OVXBGa76aZ6FVd65Xk7leRbGJc6pPo6B/gGF+b5h3lnueUVepmFZURZZ6eYBUUFF
RqGBvtr56aahlcaV7trl6UgJFF+EkZacCCbVgoyixGJQysGVjkLzFIpTcxTSizKL
FQryS4sUkjMSC0tTFXJTS3NSFVJKFXJK81KA+ZLK7spPLi4gPoVjS9fuHuAC3MnX
HbkSghVTjuWuHk7uBuWJoOo9MDC9pCiwtLysPDnT0zvKMTC8ABifmWaJzqXpucHG
yYVuhe5GQQGFzukR/h6hnu4ZwNaAs6NjUIBlWWKQeXhKsrZlkrNTaXm6d5hjbrKB
uX9BYnlZTF5hqXZpgYe+pX+qe2ZSjouhSZm7pVO5voFBWZpxSoS7RbiFYahHVHh2
eWVxskdBZFJIYKZjqqF3PlJKwBb/sbUAlowcJkUJAAA=
```

Elle est partie sur un disque partagé, que tout le monde pouvait lire. Que contient-elle ? La clé de l'émettrice E1, chiffrée. Et `phrase`, le fichier d'à côté.

Le Faussaire n'a rien eu à casser :

```console
root@pc-faussaire:/var/www/html# mkdir -p /root/butin && cd /root/butin
root@pc-faussaire:~/butin# base64 -d <<'FIN' | tar xzf -
H4sIAAAAAAAAA1O0Kc7MLUkssuOqVipTsjLUUcpNzU1KLSpWsoquVsrNT0lVsjK2
MNFRKs1MUbIy0FFKh9K5JZm5QDlDc0tLQ2MzAwNjIyNjHaWCxJIMJSul1NzUkpKi
zORUfThLL7moRElHqaSyAKhLKS0zJxXIS87PK0nNKwEK6IKAk6u7p5+Cs2tQiKeb
p7NjiCtYNCbP19PTuSLE2dkxuzDdsdzTyTHdM8jRLyCltMI8LMq70qAgtELfpCwi
OS84udw5PdLTOz/KsyrLwNWx3Lc8xMXVB2iCY7a7o2Goq1OGr3NQjmeFR5VjilO6
X5iTY76vW3ZUZUp4jkFieFhlVLBTNhC7JBkZZkaFVxgm5YZWeLg4JsbkQVT7+roa
+JUlhXvlJHmElQJVBkeG+xUAVaWHZrmWe2Qk+/lmJZf7hjga+rqkl/u6OFaFg8Sq
PMuBbghxNICLZjkF+AYWlzsHRrqEBQa6u5Z7uQNNSPN1MgC70zm9PDwoz8swMSKo
ICrCK8fTPSgnJs/TFcnuEIRqx/Ly8EAjy5LI3LDilHDTHE/XsJKoiCCD5NycLKAb
3XxDnIx8nRzdgb6oLHQP9jWxdEx3dXcKLnVycnTMdDTydHRyKXU088tOinAp9jYM
LXd1CXassDTwrCrNzYyIMsjP8DB2zK0KTEyLySsuSMypKnbxzE4Lc0orjqgKzyvN
KfAtC3TT9i8pK8nwMNEvdjJI9HbOzAlOLa8Ms/SM9AlP9E+qMrYMCA0JM8yKyUv3
883JjEoKM/IqtUwMK690TvfydI4yzKsy83cyd3F2MgtxDAaFtkcQ0M1pFq7OLo7u
joEe+kA3O/o6mgB9AfRziku5q5N+eSDQ755OGVmQ2PQINHF1Sw8MrTIq9PEuNg4p
DzbM9ksr96vQTymNLCg3KPHzLPcoj3SJyQsLMshyckovd8t3DC1z8QtLqYhK9c8K
SCkOcg2qsgzJcfEoMY9Iyi8PAqWm8kgnp8BQD8dAV1f/LEcTX5dIoBucnYuBrgp1
c6pydM7ILMhP8Qgq98+0KEt2LynwyUVOI6Y5qe5uJcnuFTk+xl4ZkUY5QDHDSmB6
CDbNSs4LLPcHugjonjQnl8By3yzH8nxns3Qfz8jCRA9gDLrkl/kYOxUlAtUipcnS
qIiMjJi8pAin4qhgy0poGixJznItjTT2KvZ1zHd3dobENDDNujgaZTv6ukc6+wY6
Oyf5ZVuk5BWZJAVkAWPT2CMrMDjVxNQ8OzQ70iczOMk02ChF38TUsyLDItnfzTIr
1CAoJNEnSN/ZLDvDJL0s28IAZEpgUVBxRomhW2ZMXqBbRGlxkIVPYXJVdq5FYb5T
YZqpfkZkWZF2mqO3WXmpC1CwNFjfws8sK80lvTIxMzCxrCA80DYmD5y5Xf1csGR4
pVodWOFjYmJBqPAxNDIzMDTFUvgUFGWWJZak6iPKnZTMIiSziSvYDLEWbDCzEQVc
dmolcQWcq59zUGRAiKuLQkCQZxjQ1wrerpGIos7Jw8Upwik9uzAjO9PdstwAmPgM
yoOzHAtQxcrLgSnSM7+8wCDHI8fJJ9PV2TE93RFU1JVDIt8zydgl0NPLKdCx3CMw
0ivSM8rTMTzUxcnRtdDJycm7xCPK3y0tr6rSzS/LMNIgqCIss9zJ0wNoQnliVUah
vpNpuXZAZHpZZG5EkU+wcVaWkX5SoEtgioGZo2WgV26Er2NkgZtXsqNBuoeXYZm2
QZCXa5lBgGVoQTbQDaahmQbOLsmF3iaZoWaV/pmOlk65LtmpQSaeSbkuFab5liH5
kWn55ukhFqlVGdrJrmUVziEZ2fplga5OhRlmRTF5lYFeYfnaycVhplWF6bk+puH6
OXn63hl5xgV+xmb6eVWmlmFp/olpBn4uIaZOoZFV4UnZTk5epelhKSkhlskmljF5
OVXBGa76aZ6FVd65Xk7leRbGJc6pPo6B/gGF+b5h3lnueUVepmFZURZZ6eYBUUFF
RqGBvtr56aahlcaV7trl6UgJFF+EkZacCCbVgoyixGJQysGVjkLzFIpTcxTSizKL
FQryS4sUkjMSC0tTFXJTS3NSFVJKFXJK81KA+ZLK7spPLi4gPoVjS9fuHuAC3MnX
HbkSghVTjuWuHk7uBuWJoOo9MDC9pCiwtLysPDnT0zvKMTC8ABifmWaJzqXpucHG
yYVuhe5GQQGFzukR/h6hnu4ZwNaAs6NjUIBlWWKQeXhKsrZlkrNTaXm6d5hjbrKB
uX9BYnlZTF5hqXZpgYe+pX+qe2ZSjouhSZm7pVO5voFBWZpxSoS7RbiFYahHVHh2
eWVxskdBZFJIYKZjqqF3PlJKwBb/sbUAlowcJkUJAAA=
FIN
root@pc-faussaire:~/butin# ls emettrice/private
emettrice.key  ocsp.key  phrase
root@pc-faussaire:~/butin# openssl req -new -key /etc/nginx/tls/boutique.key -subj '/C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example' -out faux.csr
root@pc-faussaire:~/butin# printf 'subjectAltName=DNS:boutique.combelune.example\nextendedKeyUsage=serverAuth\n' > nom.ext
root@pc-faussaire:~/butin# openssl x509 -req -in faux.csr -CA emettrice/emettrice.crt -CAkey emettrice/private/emettrice.key -passin file:emettrice/private/phrase -days 365 -extfile nom.ext -out faux.crt
Certificate request self-signature ok
subject=C = FR, O = Fruitiere de Combelune, CN = boutique.combelune.example
root@pc-faussaire:~/butin# cat faux.crt emettrice/emettrice.crt > /etc/nginx/tls/boutique.crt
root@pc-faussaire:~/butin# echo '<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>' > /var/www/html/index.html
root@pc-faussaire:~/butin# systemctl reload nginx
```

Relisez ses commandes. Vous les connaissez **toutes** : ce sont les vôtres, celles du chapitre 14. Il n'est pas entré chez vous. Il est *devenu* vous.

Et voici ce que voit la cliente, une fois que son DNS a été trompé (l'option `--resolve` joue ce rôle) :

```console
root@pc-client:~/achats# curl -s --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>
```

Aucun avertissement. Le client a bien fait son travail : la chaîne est parfaite.

### 7 h 20 : comprendre

Demandez à la cliente le certificat qu'elle a reçu :

```console
root@pc-client:~/achats# openssl s_client -connect 203.0.113.66:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout -serial -issuer -startdate | tee /root/suspect.txt
serial=2422F7C2CC0538391D2AA494C4BDB2A2613AC68E
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
notBefore=Jan  5 17:07:27 2027 GMT
```

Émis par **notre** E1. Regardons si nous l'avons signé :

```console
root@srv-ac:~# cd /root/emettrice
root@srv-ac:~/emettrice# grep -c 2422F7C2CC0538391D2AA494C4BDB2A2613AC68E index.txt
0
root@srv-ac:~/emettrice# openssl ocsp -issuer emettrice.crt -CAfile chaine.pem -serial 0x2422F7C2CC0538391D2AA494C4BDB2A2613AC68E -url http://ocsp.combelune.example/ 2> /dev/null | head -n 1
0x2422F7C2CC0538391D2AA494C4BDB2A2613AC68E: unknown
```

Zéro ligne dans le registre. Et le répondeur OCSP dit `unknown` : il ne connaît pas ce numéro.

::: remember
Un certificat signé par votre clé et **absent de votre registre** : une seule explication, quelqu'un d'autre a la clé. Ce n'est pas un incident sur un certificat. C'est la fin d'une autorité.
:::

::: question
Et si je révoquais juste ce numéro-là ?
:::

Il en a peut-être fait dix autres. Vous ne les connaissez pas, et vous ne les connaîtrez jamais tous. C'est exactement la situation de DigiNotar. Tant que E1 vit, il signe.

### 7 h 30 : le plan

La racine, elle, est à la cave, sans câble. **C'est pour ce matin que nous l'y avons mise.** Rien n'est perdu :

1. fabriquer une nouvelle émettrice, **E2**, avec une nouvelle clé ;
2. à la cave : signer E2, révoquer E1 ;
3. publier la mauvaise nouvelle ;
4. tout réémettre sous E2 ;
5. s'occuper des clients qui n'écoutent pas les listes.

Et, en même temps, prévenir. Blanche appelle la gendarmerie et la banque. Inès met un message sur la page d'accueil et sur les réseaux de la Fruitière, avec l'heure et ce que les clients doivent faire. Pas demain. Maintenant.

Qui est touché ? Tout ce que E1 a signé et qui est encore valide :

```console
root@srv-ac:~/emettrice# echeances index.txt
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
2027-02-04 /C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=Anselme Vuillet
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E1
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=artisans.combelune.example
2027-04-05 /C=FR/O=Fruitiere de Combelune/CN=boutique.combelune.example
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Blanche Perrodin
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Combelune Horodatage
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=Ines
2028-01-05 /C=FR/O=Fruitiere de Combelune/CN=r-combelune.combelune.example
```

Voilà pourquoi on tient un registre.

::: warning
Révoquer d'abord et remplacer ensuite coupe le service pendant tout l'intervalle. Remplacer d'abord laisse le Faussaire travailler un peu plus. Il n'y a pas de bonne réponse, seulement une décision, prise par Blanche et notée avec l'heure. Ici, nous descendons **une seule fois** à la cave et nous faisons les deux.
:::

### 7 h 45 : une nouvelle émettrice

```console
root@srv-ac:~/emettrice# umask 077
root@srv-ac:~/emettrice# mkdir -p /root/emettrice2/private /root/emettrice2/emis /root/emettrice2/defis && cd /root/emettrice2
root@srv-ac:~/emettrice2# touch index.txt; echo 01 > crlnumber
root@srv-ac:~/emettrice2# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-384 -sha384 -keyout private/emettrice.key -out emettrice.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune Emettrice E2'
Enter PEM pass phrase:
Verifying - Enter PEM pass phrase:
-----
```

```console
root@srv-ac:~/emettrice2# cat emettrice.csr
-----BEGIN CERTIFICATE REQUEST-----
MIIBRjCBzgIBADBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABJAF8nOXiIsy+mKspn/Go0b5vKni0QMquS5Or+dv
xXnep+q4YVhhPVJjhPg732YMd/R1KlrUyMbMvSojkhL+p/m1j2QS/mPS01CPk751
v9u230cy3o1jM1O/+o46cXOoVqAAMAoGCCqGSM49BAMDA2cAMGQCMDXBlCMMfQTD
5l+g9jJF/a3CKI6ZF1U6um6keB028buao555kRa5EBuIhWCYLmMT9QIwdbvLSQFU
0zVIXkCPK2hUSgMgZBf/+41noA/74o+HGgCiChQ5AcQbUrldoLRyu1Vg
-----END CERTIFICATE REQUEST-----
```

La phrase est neuve, elle aussi. L'ancienne est dans la poche du Faussaire.

### 8 h : à la cave

Les témoins sont là, le procès-verbal aussi. On recopie la demande, on compare l'empreinte lue à voix haute, on signe :

```console
root@ac-racine:~/racine2# cd /root/racine
root@ac-racine:~/racine# cat > e2.csr <<'FIN'
-----BEGIN CERTIFICATE REQUEST-----
MIIBRjCBzgIBADBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABJAF8nOXiIsy+mKspn/Go0b5vKni0QMquS5Or+dv
xXnep+q4YVhhPVJjhPg732YMd/R1KlrUyMbMvSojkhL+p/m1j2QS/mPS01CPk751
v9u230cy3o1jM1O/+o46cXOoVqAAMAoGCCqGSM49BAMDA2cAMGQCMDXBlCMMfQTD
5l+g9jJF/a3CKI6ZF1U6um6keB028buao555kRa5EBuIhWCYLmMT9QIwdbvLSQFU
0zVIXkCPK2hUSgMgZBf/+41noA/74o+HGgCiChQ5AcQbUrldoLRyu1Vg
-----END CERTIFICATE REQUEST-----
FIN
root@ac-racine:~/racine# openssl req -in e2.csr -noout -pubkey | openssl dgst -sha256
SHA2-256(stdin)= db7196483fcfafd87d537efaef5ab800a3b005712ecf25abb78d8e55f1ba1e74
root@ac-racine:~/racine# openssl ca -config racine.cnf -extensions v3_emettrice -days 1825 -in e2.csr -out e2.crt -notext -batch
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
Check that the request matches the signature
Signature ok
The Subject's Distinguished Name is as follows
countryName           :PRINTABLE:'FR'
organizationName      :ASN.1 12:'Fruitiere de Combelune'
commonName            :ASN.1 12:'Combelune Emettrice E2'
Certificate is to be certified until Jan  4 17:07:27 2032 GMT (1825 days)

Write out database with 1 new entries
Database updated
```

Et maintenant le geste que l'on espère ne jamais faire :

```console
root@ac-racine:~/racine# openssl ca -config racine.cnf -revoke emettrice.crt -crl_reason CACompromise
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
Revoking Certificate D3DDBB1ED564ACB4A54C7FE2F5DC9D27.
Database updated
```

```console
root@ac-racine:~/racine# openssl ca -config racine.cnf -gencrl -out racine.crl
Using configuration from racine.cnf
Enter pass phrase for /root/racine/private/racine.key:
root@ac-racine:~/racine# openssl crl -in racine.crl -noout -text | grep -A 5 "Revoked Certificates"
Revoked Certificates:
    Serial Number: 00D3DDBB1ED564ACB4A54C7FE2F5DC9D27
        Revocation Date: Jan  5 17:07:27 2027 GMT
        CRL entry extensions:
            X509v3 CRL Reason Code:
                CA Compromise
```

La raison est `CACompromise`. Elle dit au monde : ne croyez plus **rien** de ce que cette autorité a signé, pas même ce qui date d'avant.

::: question
C'est fini ?
:::

Non, et c'est le piège de ce TP. Au chapitre 29, pendant la relève, E1 a reçu un **second** certificat, signé par la racine R2. Même clé, même nom, autre signature. Qui fait confiance à R2 accepte toujours E1. Il faut la rayer deux fois :

```console
root@ac-racine:~/racine# cd /root/racine2
root@ac-racine:~/racine2# openssl ca -config racine.cnf -revoke e1-par-r2.crt -crl_reason CACompromise
Using configuration from racine.cnf
Enter pass phrase for /root/racine2/private/racine.key:
Revoking Certificate C0C2A62EB6302FFB763F749AECD77E5E.
Database updated
```

```console
root@ac-racine:~/racine2# openssl ca -config racine.cnf -gencrl -out racine.crl
Using configuration from racine.cnf
Enter pass phrase for /root/racine2/private/racine.key:
```

::: remember
On ne révoque pas une clé, on révoque **un certificat**. Si la même clé en a plusieurs, il faut les trouver tous.
:::

On remonte de la cave avec trois fichiers, tous publics :

```console
root@ac-racine:~/racine2# cat /root/racine/e2.crt /root/racine/racine.crl racine.crl
-----BEGIN CERTIFICATE-----
MIICwzCCAkqgAwIBAgIRANPdux7VZKy0pUx/4vXcnSowCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MTcwNzI3WhcNMzIw
MTA0MTcwNzI3WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABJAF8nOXiIsy+mKspn/Go0b5vKni0QMquS5Or+dv
xXnep+q4YVhhPVJjhPg732YMd/R1KlrUyMbMvSojkhL+p/m1j2QS/mPS01CPk751
v9u230cy3o1jM1O/+o46cXOoVqOB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUhYC1zME2VE3j5dLLVPTJb8mJ9/0wHwYD
VR0jBBgwFoAUvDNVdxZeOjPdsRERz9TlDHt7XbowRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2cAMGQCMHqvU1ITP0yyUeh9
xrF68VrUi49vQHQV+WaxGzNJrPm/JDcA3P3itvoAe5xFbkvd8AIwNe9oTglD3coM
0CH3dBplVw2kTWFXCChyiECRaaEfXYsD/g0NboynYQOU0rFm8uQO
-----END CERTIFICATE-----
-----BEGIN X509 CRL-----
MIIBNzCBvwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMRcNMjcwMTA1MTcwNzI3WhcNMjcwNzA0MTcwNzI3WjAyMDACEQDT3bse1WSs
tKVMf+L13J0nFw0yNzAxMDUxNzA3MjdaMAwwCgYDVR0VBAMKAQKgDjAMMAoGA1Ud
FAQDAgECMAoGCCqGSM49BAMDA2cAMGQCMCBBIWot0Cx7jUufXGHxTMEOVz9BU2OR
AKjheGb8biotLj8H+pR8TEkcpmXhUwLL7gIwMQYkTWdkBmL4DFW4/YGHdRyrYiEH
8fQbaOSs3FHXoFFAChkmIzne7nfXwDJH6e8l
-----END X509 CRL-----
-----BEGIN X509 CRL-----
MIIBODCBvwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMhcNMjcwMTA1MTcwNzI3WhcNMjcwNzA0MTcwNzI3WjAyMDACEQDAwqYutjAv
+3Y/dJrs135eFw0yNzAxMDUxNzA3MjdaMAwwCgYDVR0VBAMKAQKgDjAMMAoGA1Ud
FAQDAgEBMAoGCCqGSM49BAMDA2gAMGUCMQChm/gG5gViLfqd7StIeBEuVrryTHkR
mugTSoVUv30pbomcNG3OAlOsmepBcRu8rakCMC2B8b296KDQEqXi67QZ3Rf9xqe3
hYjrt0k2muUyv3ag5ux4AgKkXWdPnjPNkBFZ/w==
-----END X509 CRL-----
```

```console
root@srv-ac:~/emettrice2# cd /root/emettrice2
root@srv-ac:~/emettrice2# cat > emettrice.crt <<'FIN'
-----BEGIN CERTIFICATE-----
MIICwzCCAkqgAwIBAgIRANPdux7VZKy0pUx/4vXcnSowCgYIKoZIzj0EAwMwTDEL
MAkGA1UEBhMCRlIxHzAdBgNVBAoMFkZydWl0aWVyZSBkZSBDb21iZWx1bmUxHDAa
BgNVBAMME0NvbWJlbHVuZSBSYWNpbmUgUjEwHhcNMjcwMTA1MTcwNzI3WhcNMzIw
MTA0MTcwNzI3WjBPMQswCQYDVQQGEwJGUjEfMB0GA1UECgwWRnJ1aXRpZXJlIGRl
IENvbWJlbHVuZTEfMB0GA1UEAwwWQ29tYmVsdW5lIEVtZXR0cmljZSBFMjB2MBAG
ByqGSM49AgEGBSuBBAAiA2IABJAF8nOXiIsy+mKspn/Go0b5vKni0QMquS5Or+dv
xXnep+q4YVhhPVJjhPg732YMd/R1KlrUyMbMvSojkhL+p/m1j2QS/mPS01CPk751
v9u230cy3o1jM1O/+o46cXOoVqOB7DCB6TASBgNVHRMBAf8ECDAGAQH/AgEAMA4G
A1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUhYC1zME2VE3j5dLLVPTJb8mJ9/0wHwYD
VR0jBBgwFoAUvDNVdxZeOjPdsRERz9TlDHt7XbowRgYIKwYBBQUHAQEEOjA4MDYG
CCsGAQUFBzAChipodHRwOi8vcGtpLmNvbWJlbHVuZS5leGFtcGxlL3JhY2luZS1y
MS5jcnQwOwYDVR0fBDQwMjAwoC6gLIYqaHR0cDovL3BraS5jb21iZWx1bmUuZXhh
bXBsZS9yYWNpbmUtcjEuY3JsMAoGCCqGSM49BAMDA2cAMGQCMHqvU1ITP0yyUeh9
xrF68VrUi49vQHQV+WaxGzNJrPm/JDcA3P3itvoAe5xFbkvd8AIwNe9oTglD3coM
0CH3dBplVw2kTWFXCChyiECRaaEfXYsD/g0NboynYQOU0rFm8uQO
-----END CERTIFICATE-----
FIN
root@srv-ac:~/emettrice2# cat > racine.crl <<'FIN'
-----BEGIN X509 CRL-----
MIIBNzCBvwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMRcNMjcwMTA1MTcwNzI3WhcNMjcwNzA0MTcwNzI3WjAyMDACEQDT3bse1WSs
tKVMf+L13J0nFw0yNzAxMDUxNzA3MjdaMAwwCgYDVR0VBAMKAQKgDjAMMAoGA1Ud
FAQDAgECMAoGCCqGSM49BAMDA2cAMGQCMCBBIWot0Cx7jUufXGHxTMEOVz9BU2OR
AKjheGb8biotLj8H+pR8TEkcpmXhUwLL7gIwMQYkTWdkBmL4DFW4/YGHdRyrYiEH
8fQbaOSs3FHXoFFAChkmIzne7nfXwDJH6e8l
-----END X509 CRL-----
FIN
root@srv-ac:~/emettrice2# cat > racine-r2.crl <<'FIN'
-----BEGIN X509 CRL-----
MIIBODCBvwIBATAKBggqhkjOPQQDAzBMMQswCQYDVQQGEwJGUjEfMB0GA1UECgwW
RnJ1aXRpZXJlIGRlIENvbWJlbHVuZTEcMBoGA1UEAwwTQ29tYmVsdW5lIFJhY2lu
ZSBSMhcNMjcwMTA1MTcwNzI3WhcNMjcwNzA0MTcwNzI3WjAyMDACEQDAwqYutjAv
+3Y/dJrs135eFw0yNzAxMDUxNzA3MjdaMAwwCgYDVR0VBAMKAQKgDjAMMAoGA1Ud
FAQDAgEBMAoGCCqGSM49BAMDA2gAMGUCMQChm/gG5gViLfqd7StIeBEuVrryTHkR
mugTSoVUv30pbomcNG3OAlOsmepBcRu8rakCMC2B8b296KDQEqXi67QZ3Rf9xqe3
hYjrt0k2muUyv3ag5ux4AgKkXWdPnjPNkBFZ/w==
-----END X509 CRL-----
FIN
root@srv-ac:~/emettrice2# cp ../emettrice/racine.crt .
root@srv-ac:~/emettrice2# cat emettrice.crt racine.crt > chaine.pem
root@srv-ac:~/emettrice2# openssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl emettrice.crt
emettrice.crt: OK
root@srv-ac:~/emettrice2# openssl verify -CAfile racine.crt -crl_check -CRLfile racine.crl ../emettrice/emettrice.crt
C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E1
error 23 at 0 depth lookup: certificate revoked
error ../emettrice/emettrice.crt: verification failed
```

Le verdict tient en deux lignes : E2 est acceptée, E1 est refusée.

### 8 h 30 : publier

```console
root@srv-ac:~/emettrice2# for n in 1:racine 2:racine-r2; do openssl crl -in ${n#*:}.crl -outform DER -out /var/www/pki/racine-r${n%%:*}.crl; done
root@srv-ac:~/emettrice2# openssl x509 -in emettrice.crt -outform DER -out /var/www/pki/emettrice-e2.crt
root@srv-ac:~/emettrice2# chmod 644 /var/www/pki/*
root@srv-ac:~/emettrice2# ls /var/www/pki
e1-par-r2.crt	  emettrice-e1.crt  r2-par-r1.crt  racine-r1.crt  racine-r2.crt
emettrice-e1.crl  emettrice-e2.crt  racine-r1.crl  racine-r2.crl
```

En regardant bien, une surprise : `racine-r2.crl` n'avait **jamais été publiée**. Son adresse est écrite dans des certificats depuis le chapitre 29, et le fichier n'existait pas. Personne ne s'en était aperçu, parce que personne n'avait eu besoin de lire cette liste. On découvre ses oublis le jour où ils comptent. Notez-le pour la suite.

### 8 h 40 : remettre l'émettrice au travail

Le règlement ne change pas, seuls les noms changent :

```console
root@srv-ac:~/emettrice2# sed -e 's|/root/emettrice|/root/emettrice2|' -e 's|emettrice-e1|emettrice-e2|g' ../emettrice/emettrice.cnf > emettrice.cnf
root@srv-ac:~/emettrice2# grep -c emettrice-e2 emettrice.cnf
7
root@srv-ac:~/emettrice2# sed -i -e 's|/root/emettrice$|/root/emettrice2|' -e 's|/root/emettrice;|/root/emettrice2;|' -e 's|emettrice-e1|emettrice-e2|' /usr/local/sbin/publier-crl /usr/local/sbin/guichet /usr/local/sbin/veilleur
root@srv-ac:~/emettrice2# grep -n emettrice2 /usr/local/sbin/*
/usr/local/sbin/guichet:4:cd /root/emettrice2; umask 077; mkdir -p defis
/usr/local/sbin/publier-crl:3:cd /root/emettrice2
/usr/local/sbin/veilleur:3:cd /root/emettrice2
```

```console
root@srv-ac:~/emettrice2# read -rsp "Phrase de E2 : " PHRASE
Phrase de E2 :
```

```console
root@srv-ac:~/emettrice2# echo "$PHRASE" > private/phrase; unset PHRASE
root@srv-ac:~/emettrice2# publier-crl
crlNumber=0x01
nextUpdate=Jan 12 17:07:27 2027 GMT
```

```console
root@srv-ac:~/emettrice2# openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout private/ocsp.key -out ocsp.csr -subj '/C=FR/O=Fruitiere de Combelune/CN=Combelune OCSP E2' 2> /dev/null
root@srv-ac:~/emettrice2# openssl ca -config emettrice.cnf -extensions repondeur -days 90 -batch -notext -passin file:private/phrase -in ocsp.csr -out ocsp.crt 2>&1 | tail -n 1
Database updated
root@srv-ac:~/emettrice2# sed -e 's|/root/emettrice|/root/emettrice2|' -e 's|E1|E2|' /etc/systemd/system/ocsp-e1.service > /etc/systemd/system/ocsp-e2.service
root@srv-ac:~/emettrice2# systemctl daemon-reload
root@srv-ac:~/emettrice2# systemctl disable --now ocsp-e1 2> /dev/null
root@srv-ac:~/emettrice2# systemctl enable --now ocsp-e2 2> /dev/null
root@srv-ac:~/emettrice2# systemctl is-active ocsp-e2
active
```

::: warning
La phrase est de nouveau dans un fichier, à côté de la clé. Nous n'avons pas mieux ce matin, et la boutique doit rouvrir. Mais on l'écrit noir sur blanc dans le registre des écarts, avec une date de fin. Et, cette fois, la sauvegarde l'exclut.
:::

### 9 h : tout réémettre

Le robot du chapitre 36 va nous sauver la matinée. Il suffit de donner la nouvelle chaîne aux serveurs, et de lui demander de renouveler :

```console
root@pc-admin:~/atelier# cd /root/atelier
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice2/chaine.pem chaine.pem
chaine.pem                                   100% 1807     1.8KB/s   00:00
root@pc-admin:~/atelier# scp chaine.pem root@srv-web:/etc/nginx/tls/chaine-clients.pem
chaine.pem                                   100% 1807     1.8KB/s   00:00
```

```console
root@srv-web:~/robot# cat > /usr/local/sbin/rafraichir-crl <<'FIN'
#!/bin/bash
set -e
cd /etc/nginx/tls
for nom in emettrice-e2 racine-r1; do
  curl -sf http://pki.combelune.example/$nom.crl | openssl crl -inform DER -out $nom.crl
  openssl crl -in $nom.crl -noout -CAfile chaine-clients.pem 2> /dev/null
done
cat emettrice-e2.crl racine-r1.crl > revoques.pem
nginx -t 2> /dev/null
systemctl reload nginx
FIN
root@srv-web:~/robot# rafraichir-crl && renouveler boutique && renouveler artisans
boutique : notAfter=Feb  4 17:07:27 2027 GMT
artisans : notAfter=Feb  4 17:07:27 2027 GMT
```

Deux sites, deux nouvelles clés, zéro coupure. Sans lui, il aurait fallu refaire à la main, sous pression, tout le chapitre 18.

Pour les personnes, leurs demandes sont encore dans l'atelier. **Leurs** clés n'ont pas fui, on peut donc les garder :

```console
root@pc-admin:~/atelier# ssh root@srv-ac mkdir -m 700 -p /root/emettrice2/reprise
root@pc-admin:~/atelier# scp anselme-tls.csr ines-mail.csr blanche-mail.csr root@srv-ac:/root/emettrice2/reprise/ > /dev/null
root@pc-admin:~/atelier# ssh root@srv-ac 'cd /root/emettrice2; cp /root/horodatage/tsa.csr reprise/
signer() { openssl ca -config emettrice.cnf -batch -notext -passin file:private/phrase -extensions $1 -days $2 -in reprise/$3.csr -out reprise/$3.crt 2> /dev/null; }
signer personne 90 anselme-tls; signer v3_courrier 365 ines-mail; signer v3_courrier 365 blanche-mail; signer v3_horodatage 365 tsa
cp reprise/tsa.crt /root/horodatage/tsa.crt; ls reprise/*.crt'
reprise/anselme-tls.crt   reprise/ines-mail.crt
reprise/blanche-mail.crt  reprise/tsa.crt
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice2/reprise/anselme-tls.crt root@srv-ac:/root/emettrice2/reprise/ines-mail.crt root@srv-ac:/root/emettrice2/reprise/blanche-mail.crt . > /dev/null
root@pc-admin:~/atelier# curl -s --cert anselme-tls.crt --key anselme-tls.key https://artisans.combelune.example/
Bonjour CN=Anselme Vuillet,O=Fruitiere de Combelune,C=FR
```

Anselme peut de nouveau entrer.

::: info
Il reste deux clients. `R-COMBELUNE` garde un certificat signé par E1, et le tunnel du chalet tombera quand son voisin lira la nouvelle liste : refaites l'inscription du chapitre 33 avec E2, c'est votre exercice. Quant à l'autorité Windows W1, elle n'a rien : elle est signée par R2, non par E1. Une bonne hiérarchie, c'est une cloison étanche.
:::

### 10 h : est-ce que ça marche ?

La vraie boutique d'abord :

```console
root@pc-client:~/achats# curl -s https://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
root@pc-client:~/achats# openssl s_client -connect boutique.combelune.example:443 -servername boutique.combelune.example < /dev/null 2> /dev/null | openssl x509 -noout -issuer
issuer=C = FR, O = Fruitiere de Combelune, CN = Combelune Emettrice E2
```

Signée par E2. Et la fausse ? E1 est révoquée, le monde entier est prévenu :

```console
root@pc-client:~/achats# curl -s --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>
```

Aïe.

La cliente tombe **toujours** dans le piège. Vous savez pourquoi depuis le chapitre 24 : son programme ne lit pas les listes. Donnez-les-lui, et tout change :

```console
root@pc-client:~/achats# curl -s http://pki.combelune.example/racine-r1.crl | openssl crl -inform DER -out r1.crl
root@pc-client:~/achats# curl -s http://pki.combelune.example/emettrice-e1.crl | openssl crl -inform DER -out e1.crl
root@pc-client:~/achats# cat r1.crl e1.crl > listes.pem
root@pc-client:~/achats# curl -sS --resolve boutique.combelune.example:443:203.0.113.66 --crlfile listes.pem https://boutique.combelune.example/ 2>&1 | head -n 1
curl: (60) SSL certificate problem: certificate revoked
```

La révocation est correcte, publiée, signée, et n'atteint que ceux qui la lisent. Que faire des autres ?

### 11 h : aller jusqu'aux clients

Sur le poste de Blanche, sous Windows, même déception :

```powershell
PS C:\Users\Administrator> curl.exe -s --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
<h1>Fruitiere de Combelune - la boutique</h1> <p>Payez ici.</p>
```

Mais Windows possède un magasin que nous n'avons pas encore ouvert : `Disallowed`, les **certificats non autorisés**. Tout ce que l'on y range est refusé, sans lire aucune liste. Et l'on y met les **deux** certificats de E1 :

```powershell
PS C:\Users\Administrator> Invoke-WebRequest http://pki.combelune.example/emettrice-e1.crt -OutFile C:\e1.crt
PS C:\Users\Administrator> Invoke-WebRequest http://pki.combelune.example/e1-par-r2.crt -OutFile C:\e1-r2.crt
PS C:\Users\Administrator> certutil -addstore Disallowed C:\e1.crt
Disallowed "Untrusted Certificates"
Certificate "Combelune Emettrice E1" added to store.
CertUtil: -addstore command completed successfully.
PS C:\Users\Administrator> certutil -addstore Disallowed C:\e1-r2.crt
Disallowed "Untrusted Certificates"
Certificate "Combelune Emettrice E1" added to store.
CertUtil: -addstore command completed successfully.
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\Disallowed | Format-List Subject, Issuer
Subject : CN=Combelune Emettrice E1, O=Fruitiere de Combelune, C=FR
Issuer  : CN=Combelune Racine R1, O=Fruitiere de Combelune, C=FR

Subject : CN=Combelune Emettrice E1, O=Fruitiere de Combelune, C=FR
Issuer  : CN=Combelune Racine R2, O=Fruitiere de Combelune, C=FR
```

```powershell
PS C:\Users\Administrator> curl.exe -sS --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/
curl: (60) SSL certificate problem: certificate rejected
More details here: https://curl.se/docs/sslcerts.html

curl failed to verify the legitimacy of the server and therefore could not
establish a secure connection to it. To learn more about this situation and
how to fix it, please visit the web page mentioned above.
PS C:\Users\Administrator> curl.exe -s https://boutique.combelune.example/
<html><body><h1>Fruitiere de Combelune - la boutique</h1></body></html>
```

La fausse boutique est refusée, la vraie fonctionne. Dans un domaine, une stratégie de groupe pousse ce réglage sur tous les postes en une matinée.

::: info
C'est ainsi que les autorités tombées ont été bannies pour de vrai. Microsoft a mis à jour ce magasin sur toute la planète pour DigiNotar. Les navigateurs, eux, livrent leur propre liste, avec leurs mises à jour. Pour un site public, on prévient donc aussi les éditeurs des navigateurs : ils sont les seuls à pouvoir atteindre tout le monde.
:::

Pour les machines Linux, pas de magasin des interdits dans `/etc/ssl/certs`. Il reste deux armes : donner les listes à chaque programme qui sait les lire, comme notre `nginx` du chapitre 26, ou changer de racine. C'est radical, et c'est ce qu'il aurait fallu faire si la fuite avait touché la cave.

### Le soir : ce que l'on retient

On se réunit, on ne cherche pas un coupable, et l'on remplit ce tableau :

| Ce qui s'est passé | Ce que l'on change | Avant le |
|---|---|---|
| La sauvegarde contenait la clé et sa phrase | exclure `private/` ; sauvegarde de la clé séparée, chiffrée, au coffre | ce soir |
| Le partage était lisible par tous | droits revus ; une revue par trimestre | vendredi |
| Personne n'a vu les faux certificats | comparer les certificats croisés sur le réseau au registre | fin du mois |
| La liste de R2 n'était pas publiée | le veilleur surveille aussi les listes des racines | demain |
| La phrase de E2 est encore sur le disque | un coffre matériel, chapitre 38 | à fixer par Blanche |

La colonne de droite est la seule qui compte.

### Le bilan

De 7 h 10 à 11 h. DigiNotar a mis plus d'un mois à parler, et en est morte. Vous avez perdu une émettrice et gardé une racine, un registre et la confiance de vos clients.

::: audit
- La procédure « autorité compromise » existe-t-elle ? A-t-elle été **jouée** une fois, avec un chronomètre ?
- Connaît-on **tous** les certificats qui portent la clé de chaque autorité, y compris les certificats croisés ?
- Qui a le droit de décider de révoquer une émettrice ? Un dimanche ? Et si cette personne ne répond pas ?
- Chaque adresse de liste écrite dans un certificat répond-elle, aujourd'hui, avec une liste à jour ?
- Quels clients ignorent les listes, et comment les atteint-on ?
:::

::: summary
- Un certificat valide absent du registre signifie que **la clé de l'autorité a fui**.
- On remplace l'émettrice, on la révoque avec `CACompromise`, on réémet. La racine hors ligne rend cela possible en une matinée.
- On révoque **chaque** certificat qui porte la clé, y compris les croisés.
- Beaucoup de clients ignorent les listes : il faut aller les chercher, avec `Disallowed` sous Windows, avec les éditeurs pour les navigateurs.
- Prévenir vite n'est pas une option.
:::

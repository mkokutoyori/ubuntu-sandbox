## Annexe C : les messages d'erreur, et quoi en faire

Une négociation ratée laisse **deux** messages, un de chaque côté, et ils ne se valent pas. Celui qui demande sait seulement qu'on lui a dit non. **Celui qui refuse sait pourquoi.** Lisez donc toujours les deux journaux, et croyez le second.

Les textes sont donnés tels que nos passerelles les écrivent. D'une version à l'autre, un mot peut changer.

::: info
Avant de croire un message, lisez son **heure**. Et avant de comparer deux heures, comparez les **horloges** (chapitre 22).
:::

### Silence : personne ne répond

| Le message | Où | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|---|
| `giving up after 5 retransmits`, puis `establishing IKE_SA failed, peer not responding` | strongSwan | pas une seule réponse | adresse d'en face, filtre sur UDP 500 et 4500, version d'IKE | 23 |
| `Session status: DOWN-NEGOTIATING` | Cisco | j'appelle, en vain | la même chose | 22 |
| `Session status: DOWN` | Cisco | personne n'a rien demandé | envoyer du trafic ; relire la liste, puis le NAT | 22 |
| `Remote Access error 809` | Windows | le serveur ne répond pas | UDP 500 et 4500 bloqués sur le chemin | 19 |
| `Remote Access error 868` | Windows | le nom du serveur est introuvable | DNS, ou faute de frappe | 19 |
| `%CRYPTO-4-IKE_DPD_TIMEOUT: DPD: peer … declared dead` | Cisco | un voisin qui répondait ne répond plus | la ligne, ou la passerelle d'en face | 10 |
| `Destination net unreachable`, envoyé par l'opérateur | un `ping` | le paquet est parti **en clair** | liste du trafic, exemption de NAT | 15 |

### Phase 1 : la recette

| Le message | Où | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|---|
| `received NO_PROPOSAL_CHOSEN notify error` | strongSwan, qui demande | aucune recette commune | comparer algorithmes et groupe, ligne à ligne | 23 |
| `received proposals unacceptable` | strongSwan, qui refuse | la même chose, vue d'en face | la même chose | 23 |
| `no IKE config found for …, sending NO_PROPOSAL_CHOSEN` | strongSwan | ce voisin-là m'est inconnu | l'adresse de `right=` | 23 |
| `phase1 proposal mismatch` | Huawei | recettes différentes | `display ike proposal`, des deux côtés | 23 |
| `peer SA proposal not match local policy` | FortiGate | la même chose ; aussi pour la **phase 2** | `show vpn ipsec phase1-interface`, puis `phase2-interface` | 23 |
| `Processing of Aggressive mode failed with peer at …` | Cisco | mode agressif demandé, et refusé | passer l'autre côté en IKEv2 | 23 |
| `Remote Access error 13868 - Policy match error.` | Windows | Windows et la passerelle n'ont pas de recette commune | `Set-VpnConnectionIPsecConfiguration` | 19 |

### Phase 1 : l'identité

| Le message | Où | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|---|
| `received AUTHENTICATION_FAILED notify error` | strongSwan, qui demande | on n'a pas cru que c'était moi | lire le journal d'**en face** | 23 |
| `probable preshared key mismatch` | FortiGate | la clé n'est sans doute pas la même | la **retaper** des deux côtés | 23 |
| `authentication fail` | Huawei | clé ou identité refusée | la même chose | 23 |
| `tried 1 shared key for …, but MAC mismatched` | strongSwan, qui refuse | la clé essayée n'est pas la bonne | la retaper ; vérifier les **adresses** devant elle dans `/etc/ipsec.secrets` | 23 |
| `no shared key found for …` | strongSwan | aucune ligne ne parle de vous, ni de lui | `/etc/ipsec.secrets`, puis `ipsec rereadsecrets` | 23 |
| `no matching peer config found` | strongSwan | la clé peut être bonne, l'**identité** ne l'est pas | `leftid`, `rightid` | 23 |
| `no trusted … public key found for …` | strongSwan | je ne connais pas l'autorité de ce certificat | installer le certificat de l'autorité | 18 |
| `Remote Access error 13801 - IKE authentication credentials are unacceptable.` | Windows | le certificat du serveur ne convient pas | l'autorité, et le nom inscrit au certificat | 19 |
| `Remote Access error 13806` | Windows | aucun certificat valable sur la machine | le magasin de certificats de l'**ordinateur** | 19 |
| `Remote Access error 691` | Windows | nom ou mot de passe refusé | le compte | 19 |

### Phase 2 : le trafic

| Le message | Où | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|---|
| `received NO_PROPOSAL_CHOSEN notify, no CHILD_SA built` | strongSwan | phase 1 bonne, recettes de **phase 2** différentes | `esp=`, et la PFS | 24 |
| `received TS_UNACCEPTABLE notify, no CHILD_SA built` | strongSwan | les réseaux ne se recouvrent pas | les deux listes doivent être en miroir | 24 |
| `failed to establish CHILD_SA, keeping IKE_SA` | strongSwan | conséquence de la ligne au-dessus | lire la ligne au-dessus | 24 |
| `selectors(total,up): 1/0` | FortiGate | phase 2 configurée, pas debout | `src-subnet`, `dst-subnet` | 27 |

### Le tunnel est monté, le trafic non

| Le message | Où | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|---|
| `Denied by forward policy check (policy 0)` | FortiGate, `diagnose debug flow` | aucune politique n'accepte ce paquet | une politique par sens, active, avec le bon service | 24 |
| `(policy DROP … packets)` | `iptables -L -v -n` | la chaîne jette, faute de règle | `FORWARD` pour ce qui traverse | 27 |
| `Frag needed and DF set` | `ping` | paquet trop gros | réduire la MSS | 14 |
| `replay` qui augmente | tous | paquets en double, ou très en désordre | la ligne, avant l'espion | 24 |

### Autour du tunnel

| Le message | Où | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|---|
| `no matching key exchange method found` | `ssh` | le client et l'équipement n'ont pas d'algorithme commun | l'accepter pour **une** commande ; prévoir la mise à jour | 25 |
| `Connection refused` | `ssh`, `curl` | une machine vivante dit non | le service, ou la liste d'administration | 25, 27 |
| `The entry is used by other … entries` | FortiGate | on ne supprime pas une pièce dont une autre se sert | politique, puis route, puis phase 2, puis phase 1 | 26 |
| `Permission denied` | `ssh` | le compte, la clé ou le mot de passe | le compte | 25 |

::: remember
Le message le plus utile de toute cette annexe n'y figure pas : c'est celui de **l'autre côté**. Demandez-le. Un appel de deux minutes à la personne d'en face vaut une heure de suppositions.
:::

Vous voilà au bout. Fermez le livre, ouvrez le laboratoire, et cassez quelque chose.

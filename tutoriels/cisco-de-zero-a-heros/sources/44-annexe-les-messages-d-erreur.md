## Annexe C : les messages d'erreur, et quoi en faire

Un message d'erreur est une aide, pas un reproche. Voici ceux que vous rencontrerez, rangés par l'endroit où ils apparaissent. D'une version à l'autre, un mot peut changer.

### En tapant une commande

| Le message | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|
| `% Invalid input detected at '^' marker.` | le mot au-dessus du `^` n'existe pas **ici** | corriger ce mot, ou changer de mode : regardez l'invite | 3 |
| `% Incomplete command.` | il manque la fin | ajouter une espace, puis `?` | 3 |
| `% Ambiguous command:  "sh ip i"` | plusieurs mots commencent ainsi | ajouter une lettre | 3 |
| `Translating "shwo"...domain server` | votre faute de frappe est prise pour un nom de machine | `Ctrl`+`Maj`+`6`, puis `no ip domain-lookup` | 4 |
| `% startup-config is not present` | rien n'a jamais été enregistré | `write memory` | 4 |

### Dans le journal : les liaisons

| Le message | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|
| `%LINK-3-UPDOWN … changed state to down` | plus de courant sur le câble | le câble, ou l'équipement d'en face | 6 |
| `%LINEPROTO-5-UPDOWN … down`, seul | le câble est bon, mais on ne se comprend pas | comparer la configuration des deux bouts | 6 |
| `%LINK-5-CHANGED … administratively down` | quelqu'un a tapé `shutdown` | demander à qui ; sinon `no shutdown` | 6 |
| `%EC-5-UNBUNDLE … left the port-channel` | un câble a quitté le groupe | son état, puis l'égalité des deux configurations | 11 |
| `%SW_MATM-4-MACFLAP_NOTIF … is flapping` | un même visage apparaît tour à tour derrière deux prises | une boucle, ou deux machines qui ont la même adresse MAC | 28 |

### Dans le journal : le routage

| Le message | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|
| `%OSPF-5-ADJCHG … from LOADING to FULL` | un voisin est arrivé | rien, bonne nouvelle | 14 |
| `… Neighbor Down: Dead timer expired` | il a cessé de dire bonjour, sans prévenir | la liaison au-delà de votre câble, ou l'équipement d'en face | 14 |
| `… Neighbor Down: Interface down or detached` | **votre** interface est tombée | le câble | 14 |
| `%HSRP-5-STATECHANGE … Standby -> Active` | la doublure est entrée en scène | chercher ce qui est arrivé au titulaire | 16 |
| `%BGP-5-ADJCHANGE: neighbor … Down` | un voisin BGP est perdu, avec toutes ses routes | la liaison, puis la liste d'accès (port 179) | 40 |
| `%TCP-6-BADAUTH: No MD5 digest from …` | le voisin BGP se présente sans mot de passe | `neighbor … password`, le même des deux côtés | 38 |
| `% Network not in table` | aucune route précise vers cette adresse | la route, ou le protocole qui aurait dû l'apprendre | 14 |

### Dans le journal : la sécurité

| Le message | Ce qu'il veut dire | Le remède | Chap. |
|---|---|---|---|
| `%SYS-5-CONFIG_I: Configured from …` | quelqu'un a modifié la configuration | vérifier que c'était prévu, et que vous savez qui | 19 |
| `%SEC_LOGIN-4-LOGIN_FAILED` | un mot de passe refusé | un, c'est une faute de frappe ; cinquante, c'est une attaque | 33 |
| `%PORT_SECURITY-2-PSECURE_VIOLATION` | un visage inconnu s'est présenté à cette prise | aller voir **qui**, avant de rouvrir | 28 |
| `%PM-4-ERR_DISABLE … putting Fa0/3 in err-disable state` | l'équipement a fermé la prise lui-même | traiter la cause, puis `shutdown` et `no shutdown` | 28 |
| `%SPANTREE-2-BLOCK_BPDUGUARD` | un commutateur s'est présenté sur une prise de poste | trouver le petit boîtier sous le bureau | 30 |

### Chez l'utilisateur

| Ce qu'il voit | Ce que cela veut dire | Par où commencer | Chap. |
|---|---|---|---|
| une adresse en `169.254.x.x` | aucun standard n'a répondu | le VLAN de sa prise, puis le carnet DHCP | 13 |
| une adresse d'une **autre** pièce | sa prise est dans le mauvais VLAN | `show vlan brief` | 17 |
| `Destination host unreachable`, venu de sa propre adresse | la machine visée ne répond pas, dans sa rue | la machine, ou sa prise | 8 |
| `Request timed out` | l'aller **ou** le retour s'est perdu | suivre le paquet, et écouter à l'arrivée | 6 |
| la passerelle répond, Internet non | le problème est au-delà du carrefour | la route par défaut, le NAT, puis le filtrage | 15 |
| « c'est lent » | tout et n'importe quoi | les compteurs d'erreurs de sa prise, avant toute théorie | 25 |

::: remember
Un message se lit avec **son heure** et **son auteur**. Le même texte, sur deux équipements, à dix secondes d'intervalle, raconte une histoire : il suffit de le lire dans l'ordre.
:::

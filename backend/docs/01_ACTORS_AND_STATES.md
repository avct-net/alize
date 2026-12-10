# Acteurs, états et implantation administrative

## 1. Taxonomie des membres

`MembershipRegistry` est la source de vérité des profils. Les valeurs de `MemberType` sont immuables et ne doivent jamais être réordonnées.

| Valeur | Type | Rôle fonctionnel |
| ---: | --- | --- |
| 0 | `NONE` | Adresse non enregistrée ; ne peut pas être choisie à l’inscription |
| 1 | `ARTIST` | Artiste, créateur ou porteur de projet |
| 2 | `CULTURAL_MEDIATOR` | Médiateur culturel |
| 3 | `CURATOR` | Commissaire d’exposition |
| 4 | `INSTITUTIONAL_OPERATOR` | Opérateur institutionnel |
| 5 | `JOURNALIST` | Journaliste ou critique d’art |
| 6 | `MEMBER` | Membre standard de la communauté |
| 7 | `EXHIBITION_VENUE` | Lieu de diffusion, éligible au `collectivelyBoost` |
| 8 | `PRIVATE_OPERATOR` | Opérateur privé du secteur culturel |
| 9 | `RESEARCHER` | Chercheur, universitaire ou historien |
| 10 | `ARTIST_RUN_SPACE` | Espace porté par des artistes, éligible au `collectivelyBoost` |
| 11 | `CONTEMPORARY_ART_NETWORK` | Réseau d’art contemporain, éligible au `collectivelyBoost` |

Les listes `sponsorableTypes`, `boostableTypes` et `couponTargetTypes` sont des configurations administrées distinctes. L’appartenance à l’une n’implique jamais l’appartenance à une autre.

## 2. Statuts et activité

Les cinq `MemberStatus` sont `NONE`, `BENEFACTOR`, `PATRON`, `GUEST` et `FOUNDER`. Ils sont exclusivement honorifiques et ne donnent aucun droit on-chain. Les pouvoirs opérationnels relèvent uniquement d’`AccessControl`.

Le booléen `isActive` est indépendant du statut honorifique. Une suspension peut bloquer les nouvelles opérations qui exigent un membre actif, mais jamais les retraits de wallet, `unstake`, `claimRewards`, la récupération du principal ou les corrections d’opérations existantes.

Un membre inscrit n’entre dans les compteurs de diversité de l’IRC qu’après sa première activité. Les compteurs `registeredMembers*` et `countedMembers*` restent donc distincts.

## 3. Implantation administrative

Chaque profil contient une implantation minimisée :

```solidity
struct GeoLocation {
    bytes2 countryCode;
    bytes3 subdivisionCode;
}
```

- `countryCode` est un code ISO 3166-1 alpha-2 en majuscules ASCII.
- `subdivisionCode` est la partie locale d’ISO 3166-2, sans préfixe pays, sur un à trois caractères alphanumériques majuscules.
- Les `bytesN` Solidity sont alignés à gauche et complétés par des zéros à droite. Un octet nul interne ou préfixe est rejeté ; seul le padding terminal est canonique.
- Une subdivision vide est acceptée uniquement lorsque `subdivisionRequired[country] == false`.
- En France, le département est obligatoire pour les onze types de membres, y compris `2A`, `2B` et les départements d’outre-mer.

Aucune coordonnée GPS, adresse postale, localisation précise ou donnée de suivi des personnes n’est enregistrée. La localisation signée constitue un engagement du signataire sur une déclaration, pas une preuve de présence physique ; les justificatifs et la validation humaine restent off-chain.

### Locale et pays présélectionné

`fr_FR` est uniquement la locale applicative par défaut. `FR` est le pays présélectionné dans l’interface. Ces deux paramètres ne sont pas transmis aux contrats et ne remplacent jamais une localisation absente. Une inscription doit toujours fournir explicitement une localisation prise en charge.

### Référentiel initial

| Pays | Subdivision | Référentiel initial |
| --- | --- | --- |
| France (`FR`) | Obligatoire | 101 départements, Corse et cinq départements d’outre-mer inclus |
| Belgique (`BE`) | Obligatoire | `BRU`, `VLG`, `WAL` |
| Allemagne (`DE`) | Obligatoire | 16 Länder |
| Espagne (`ES`) | Obligatoire | Communautés autonomes, Ceuta et Melilla |
| Italie (`IT`) | Obligatoire | 20 régions |
| Pays-Bas (`NL`) | Obligatoire | 12 provinces |
| Portugal (`PT`) | Facultative | Districts et régions autonomes ; niveau national vide autorisé |

La source de vérité de cette configuration de départ est `scripts/geography.ts`, partagée par le déploiement et les fixtures. Le référentiel on-chain est administré par `MembershipRegistry`, sans contrat géographique dédié ni redéploiement lors d’une extension.

## 4. Inscription et attestation

L’attestation EIP-712 `PaymentAttestation` contient :

```text
locationHash = keccak256(abi.encode(countryCode, subdivisionCode))
```

`registerMember` vérifie simultanément le référentiel et ce hash. Une attestation signée pour un territoire ne peut donc pas être utilisée pour un autre. La ventilation de la cotisation, le wallet et la carte ne sont produits qu’après ces vérifications.

Les clés d’agrégation sont :

```text
geoKey     = keccak256(abi.encode(countryCode, subdivisionCode))
countryKey = keccak256(abi.encode(countryCode))
```

## 5. Packing du profil

`MemberProfile` occupe exactement trois slots :

- slot 0 : type, statut, activité, deux horodatages, pays et subdivision, soit 24 octets ;
- slot 1 : adresse du wallet ;
- slot 2 : `cardId`.

Les champs géographiques sont stockés à plat aux offsets 19 et 21 du slot 0. La suite `test/Geography.test.ts` vérifie directement les trois slots et le storage layout généré par solc.

## 6. Changement d’implantation

`setMemberLocation` est réservé au `MODERATOR_ROLE` et exige une nouvelle localisation actuellement prise en charge. Le transfert est atomique :

- le stock total des membres est déplacé de l’ancienne clé vers la nouvelle ;
- si le membre est déjà comptabilisé, le sous-stock `countedMembers*` est également déplacé ;
- les totaux globaux ne changent pas ;
- activités, réalisations, contributions, coupons et périodes closes restent rattachés à leur territoire d’origine.

Un déménagement ne constitue donc ni une réécriture historique ni une double comptabilisation.

## 7. Annuaire et représentation publique

L’annuaire peut exposer le pays et la subdivision administrative déclarés, le type de membre, le statut honorifique et les métadonnées publiques de la carte. Il ne doit exposer aucune adresse privée ni coordonnée précise. Les critères de validation professionnelle et les justificatifs sont traités off-chain ; seuls l’état et les engagements nécessaires au fonctionnement du protocole sont on-chain.

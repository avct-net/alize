# Brique ERC-4337 v0.7 — Alize Chain sur L1 Avalanche

Ce dossier accompagne les contrats ERC-4337 v0.7 (`contracts/aa/`) :

- **`AlizeEntryPointV07.sol`** : EntryPoint v0.7 déployé automatiquement si le singleton canonique (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`) n'est pas déjà présent sur ton L1.
- **`AlizeSmartAccount.sol`** : Smart Account EIP-1167 (`Account` + `SignerECDSA` OpenZeppelin v5.6 + **ERC-1271** pour `ActionValidator` + **`ERC721Holder`** pour `MembershipCard._safeMint`).
- **`AlizeSmartAccountFactory.sol`** : Factory déterministe `CREATE2` (`createAccount` / `getAddress`).
- **`AlizeVerifyingPaymaster.sol`** : Paymaster sponsorisant le gas (`minBaseFee = 1 wei`) avec signature ECDSA off-chain et whitelist stricte des contrats Alize.

## 1. Déploiement sur ton L1 Avalanche

```bash
cd backend

# 1) Déployer les contrats cœur Alize
npx hardhat run scripts/deploy.ts --network alize

# 2) Déployer la brique ERC-4337 v0.7 + financer le Paymaster + whitelister les contrats cœur
PAYMASTER_INITIAL_DEPOSIT_ETH=0.1 \
PAYMASTER_STAKE_ETH=0.01 \
npx hardhat run scripts/deploy-aa.ts --network alize
```

> Sur un L1 Avalanche à `minBaseFee = 1 wei`, `0.1` token natif déposé sur le Paymaster couvre plusieurs millions de `UserOperation`.

## 2. Démarrer le Bundler Pimlico Alto (Debian 13)

Prévois 1 ou 2 comptes exécuteurs (`ALTO_EXECUTOR_PRIVATE_KEYS`) financés avec un petit montant de ton token natif L1 (ex. `0.1` token chacun), puis lance :

```bash
ALIZE_RPC_URL=https://ton-l1-avalanche/ext/bc/<blockchainID>/rpc \
ENTRYPOINT_V07=<adresse affichée par deploy-aa.ts> \
ALTO_EXECUTOR_PRIVATE_KEYS=0x<clé_exécuteur_1> \
ALTO_UTILITY_PRIVATE_KEY=0x<clé_utilitaire> \
docker compose -f aa/docker-compose.alto.yml up -d
```

Vérification :

```bash
curl -s http://localhost:4337 \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}'
```

## 3. Brancher le Frontend Next.js (`frontend/.env.local`)

```env
NEXT_PUBLIC_RPC_URL=https://ton-l1-avalanche/ext/bc/<blockchainID>/rpc
NEXT_PUBLIC_CHAIN_ID=<ton_chain_id>
NEXT_PUBLIC_ENTRYPOINT_ADDRESS=<EntryPointV07>
NEXT_PUBLIC_AA_FACTORY_ADDRESS=<AlizeSmartAccountFactory>
NEXT_PUBLIC_PAYMASTER_ADDRESS=<AlizeVerifyingPaymaster>
NEXT_PUBLIC_BUNDLER_URL=http://localhost:4337

# Côté serveur uniquement (signataire du Paymaster)
PAYMASTER_SIGNER_PRIVATE_KEY=0x...
```

Dès que ces 4 variables `NEXT_PUBLIC_*` sont renseignées, les comptes email/AA du frontend exécutent automatiquement de vraies `UserOperation` ERC-4337 v0.7 sponsorisées (0 gas pour l'adhérent).

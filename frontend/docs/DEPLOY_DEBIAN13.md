# Procédure de déploiement — Frontend Alize Chain sur Debian 13 + Apache2 (`https://alize.network`)

Cette procédure déploie l'application Next.js 15 (front + routes API `/api/aa/bundler`, `/api/aa/paymaster`, `/api/payment/attest`, `/api/news`, `/api/actors`, `/api/auth/*`, `/api/uploads/*`) sur un serveur **Debian 13 (Trixie)** derrière **Apache2 + Let's Encrypt (Certbot)**, gérée par un service **`systemd`** durci sous un utilisateur non-privilégié `alize`.

---

## Architecture cible

```text
Internet (HTTPS :443)
   │
   ▼
Apache2 (alize.network, mod_proxy_http, TLS Let's Encrypt, LimitRequestBody 15 Mo)
   │  ProxyPass / http://127.0.0.1:3000/
   ▼
systemd : alize-frontend.service (user: alize, écoute uniquement 127.0.0.1:3000)
   ├── /opt/alize-frontend/.env.local          (chmod 600, jamais écrasé)
   ├── /opt/alize-frontend/data/               (stockage JSON + uploads, jamais écrasé)
   │     ├── actors/
   │     ├── uploads/
   │     ├── news.json
   │     ├── member-accounts.json
   │     └── admin-credentials.json
   └── Appels sortants HTTPS -> Avalanche L1 RPC (chainId 69331)
```

> **Fichiers fournis dans ce dépôt :**
> - `.env.example` — template de configuration production (adresses L1 Option 2B pré-remplies)
> - `deploy/alize-frontend.service` — unité `systemd` durcie
> - `deploy/apache2-alize.network.conf` — VirtualHost Apache2 HTTP + HTTPS complet
> - `deploy/deploy-from-local.sh` — script de mise à jour `rsync` + build + redémarrage + healthcheck

---

## Prérequis

1. **DNS configuré** : les enregistrements `A` (et `AAAA` si IPv6) de `alize.network` et `www.alize.network` pointent vers l'IP publique de ton serveur Debian 13.
   ```bash
   dig +short alize.network
   dig +short www.alize.network
   ```
2. **Accès SSH avec privilèges `sudo`** sur le serveur Debian 13 (ex. `debian@alize.network`).
3. **Ports réseau ouverts** : `22` (SSH), `80` (ACME/redirection), `443` (HTTPS). Le port `3000` reste strictement local (`127.0.0.1`).

---

## Étape 1 — Préparation du serveur Debian 13 (Apache2)

Connecte-toi au serveur en SSH :

```bash
ssh debian@alize.network
```

### 1.1 Mise à jour et installation des paquets

Debian 13 (Trixie) inclut Node.js 20 LTS nativement dans les dépôts officiels :

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y nodejs npm apache2 certbot python3-certbot-apache rsync curl ufw git
node -v   # Doit être >= 20.x
npm -v
```

*(Optionnel : si tu préfères Node.js 22 LTS, ajoute le dépôt NodeSource avant `apt install nodejs`.)*

### 1.2 Activer les modules Apache2 nécessaires au reverse proxy

```bash
sudo a2enmod proxy proxy_http proxy_wstunnel headers ssl rewrite
sudo systemctl reload apache2
```

### 1.3 Pare-feu (`ufw`)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'WWW Full'
sudo ufw enable
sudo ufw status
```

### 1.4 Création de l'utilisateur système `alize` et du répertoire

```bash
sudo useradd --system --create-home --home-dir /home/alize --shell /usr/sbin/nologin alize
sudo mkdir -p /opt/alize-frontend/data
sudo chown -R alize:alize /opt/alize-frontend
```

---

## Étape 2 — Premier transfert des sources et configuration `.env.local`

### 2.1 Copier les sources depuis ton Mac (sans `node_modules` ni `.next`)

Depuis le dossier `frontend/` sur ton Mac :

```bash
rsync -az \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude '.env.local' \
  --exclude '.DS_Store' \
  --exclude 'tsconfig.tsbuildinfo' \
  --exclude 'data/' \
  --rsync-path="sudo rsync" \
  ./ debian@alize.network:/opt/alize-frontend/
```

### 2.2 (Optionnel) Initialiser le dossier `data/` depuis ton Mac

Si tu souhaites reprendre tes acteurs, actualités, images uploadées et identifiants admin existants lors du **premier déploiement uniquement** :

```bash
rsync -az --rsync-path="sudo rsync" \
  ./data/ debian@alize.network:/opt/alize-frontend/data/
```

> Pour les mises à jour ultérieures, ne synchronise **jamais** `data/` afin de ne pas écraser les comptes membres (`member-accounts.json`), actualités ou images créés en production.

### 2.3 Créer et sécuriser `.env.local` sur le serveur

Sur le serveur Debian 13 :

```bash
sudo cp /opt/alize-frontend/.env.example /opt/alize-frontend/.env.local
sudo nano /opt/alize-frontend/.env.local
```

Remplace impérativement :
- `FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY` par la clé privée du signataire Fondation (`0x2b3e...E10F`)
- `PAYMASTER_SIGNER_PRIVATE_KEY` par la clé privée du signataire Paymaster (`0x2b3e...E10F`)
- Vérifie que `NEXT_PUBLIC_METADATA_BASE_URL=https://alize.network/api/metadata/cards/` et `NEXT_PUBLIC_BUNDLER_URL=/api/aa/bundler`.

Puis verrouille les permissions :

```bash
sudo chown -R alize:alize /opt/alize-frontend
sudo chmod 600 /opt/alize-frontend/.env.local
sudo chmod 600 /opt/alize-frontend/data/admin-credentials.json 2>/dev/null || true
sudo chmod 600 /opt/alize-frontend/data/member-accounts.json 2>/dev/null || true
```

---

## Étape 3 — Installation des dépendances et build de production

Toujours sur le serveur, exécute le build **en tant qu'utilisateur `alize`** :

```bash
sudo -u alize bash -lc 'cd /opt/alize-frontend && npm ci && npm run build'
```

> **Important Next.js :** toutes les variables préfixées par `NEXT_PUBLIC_*` sont compilées dans le bundle lors de `npm run build`. Si tu modifies une adresse de contrat ou le RPC dans `.env.local`, relance `npm run build` puis redémarre le service.

---

## Étape 4 — Mise en place du service `systemd`

Sur le serveur :

```bash
sudo cp /opt/alize-frontend/deploy/alize-frontend.service /etc/systemd/system/alize-frontend.service
sudo systemctl daemon-reload
sudo systemctl enable --now alize-frontend
sudo systemctl status alize-frontend --no-pager
```

Vérifie que Next.js répond localement sur le port `3000` :

```bash
curl -I http://127.0.0.1:3000/
```

Tu dois obtenir `HTTP/1.1 200 OK`.

---

## Étape 5 — Configuration HTTPS (`https://alize.network`) avec Apache2 + Certbot

### 5.1 Si tu n'as pas encore de certificat Let's Encrypt pour `alize.network`

Crée d'abord un VirtualHost HTTP minimal (car Apache2 refusera de démarrer si `/etc/letsencrypt/live/alize.network/fullchain.pem` n'existe pas encore) :

```bash
sudo tee /etc/apache2/sites-available/alize.network.conf >/dev/null <<'EOF'
<VirtualHost *:80>
    ServerName alize.network
    ServerAlias www.alize.network
    DocumentRoot /var/www/html

    ProxyPreserveHost On
    ProxyPass /.well-known/acme-challenge/ !
    ProxyPass / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/
</VirtualHost>
EOF

sudo a2ensite alize.network.conf
sudo apache2ctl configtest && sudo systemctl reload apache2
```

Génère ensuite le certificat TLS (et `/etc/letsencrypt/options-ssl-apache.conf`) via Certbot :

```bash
sudo certbot --apache -d alize.network -d www.alize.network \
  --email contact@alize.network --agree-tos --no-eff-email
```

### 5.2 Activer le VirtualHost Apache2 de production complet

Une fois le certificat présent dans `/etc/letsencrypt/live/alize.network/`, installe le VirtualHost complet fourni (incluant redirections, en-têtes de sécurité, limite 15 Mo pour les uploads, cache `/_next/static/` et timeouts 90 s pour les routes ERC-4337/L1) :

```bash
sudo cp /opt/alize-frontend/deploy/apache2-alize.network.conf /etc/apache2/sites-available/alize.network.conf
# Si Certbot a créé un fichier séparé alize.network-le-ssl.conf, désactive-le pour éviter un doublon :
sudo a2dissite alize.network-le-ssl.conf 2>/dev/null || true
sudo a2ensite alize.network.conf
sudo apache2ctl configtest && sudo systemctl reload apache2
```

Vérifie le renouvellement automatique Certbot :

```bash
sudo certbot renew --dry-run
```

---

## Étape 6 — Vérifications post-déploiement

Depuis ton Mac ou le serveur :

```bash
# 1. Page d'accueil HTTPS
curl -I https://alize.network/

# 2. Redirection www -> apex
curl -I https://www.alize.network/

# 3. Bundler ERC-4337 intégré (doit retourner EntryPoint v0.7 et chainId 0x10ed3 = 69331)
curl -s -X POST https://alize.network/api/aa/bundler \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}'

curl -s -X POST https://alize.network/api/aa/bundler \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"eth_chainId","params":[]}'

# 4. API Actualités (tri IRC décroissant)
curl -s "https://alize.network/api/news?scope=public" | head -c 400
```

Consulter les logs en direct si besoin :

```bash
sudo journalctl -u alize-frontend -f
sudo tail -f /var/log/apache2/alize-error.log
```

---

## Étape 7 — Mises à jour ultérieures & sauvegardes

### Déployer une nouvelle version en une commande (depuis ton Mac)

```bash
cd /Users/avct/develop/alyra/261204agy-002620/frontend
SERVER="debian@alize.network" ./deploy/deploy-from-local.sh
```

Le script synchronise le code en **préservant `.env.local` et `data/`**, exécute `npm ci && npm run build` sous `alize`, redémarre `alize-frontend.service` et vérifie `https://alize.network/` + `/api/aa/bundler`.

### Sauvegarde quotidienne automatique de `data/` (sur le serveur)

```bash
sudo mkdir -p /var/backups/alize-frontend
sudo tee /etc/cron.daily/alize-data-backup >/dev/null <<'EOF'
#!/bin/sh
set -e
tar -czf "/var/backups/alize-frontend/data-$(date +%F).tar.gz" -C /opt/alize-frontend data
find /var/backups/alize-frontend -type f -name 'data-*.tar.gz' -mtime +30 -delete
EOF
sudo chmod +x /etc/cron.daily/alize-data-backup
```

---

## Points d'attention / Dépannage rapide

| Symptôme | Cause probable & solution |
| --- | --- |
| `Invalid command 'ProxyPass'` ou `'RequestHeader'` lors de `apache2ctl configtest` | Activer les modules manquants : `sudo a2enmod proxy proxy_http proxy_wstunnel headers ssl rewrite && sudo systemctl restart apache2`. |
| `EACCES` sur `/api/news`, `/api/actors`, `/api/auth/verify` ou `/api/uploads/*` | Vérifier `sudo chown -R alize:alize /opt/alize-frontend/data` et que `ReadWritePaths=/opt/alize-frontend/data` est bien présent dans `alize-frontend.service`. |
| `413 Request Entity Too Large` à l'upload d'une image | Vérifier `LimitRequestBody 15728640` dans `/etc/apache2/sites-available/alize.network.conf` puis `sudo systemctl reload apache2`. |
| `504 Proxy Error` lors de la validation d'adhésion ERC-4337 | Vérifier `ProxyTimeout 90` et `timeout=90` sur `ProxyPass` dans le vhost Apache2, ainsi que la joignabilité du RPC Avalanche L1 depuis le serveur. |
| Nouvelles adresses de contrats non prises en compte | Les variables `NEXT_PUBLIC_*` sont injectées au build : relancer `sudo -u alize bash -lc 'cd /opt/alize-frontend && npm run build'` puis `sudo systemctl restart alize-frontend`. |
| `StaleOraclePrice` à l'inscription | `/api/payment/attest` rafraîchit automatiquement `AlizePriceOracle.heartbeat()` via `FOUNDATION_PAYMENT_SIGNER_PRIVATE_KEY` ; vérifier que ce compte dispose d'un peu d'ALIZE natif pour le gas sur le L1 `69331`. |

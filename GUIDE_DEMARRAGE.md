# Medcare — Guide de démarrage, de zéro

Vous avez deux dossiers :
- **`medcare-mobile`** : l'application (téléphone et site web).
- **`medcare-backend`** : le serveur (comptes, rendez-vous, chat, IA, base de données).

L'application ne fonctionne qu'avec le serveur. Ce guide propose trois façons de la voir, de la plus simple à la plus complète. **Commencez par le Parcours A** : il est gratuit, ne demande aucun compte en ligne et vous montre tout.

---

## Étape 0 — Installer Node.js (une seule fois)
1. Allez sur **nodejs.org** et téléchargez la version **22 LTS**. Installez-la en laissant les options par défaut.
2. Ouvrez `cmd` (touche Windows, tapez `cmd`, Entrée) et tapez `node -v`. Vous devez voir `v22.…`.
3. Faites un clic droit sur chaque fichier `.zip` → **Extraire tout**. Placez les deux dossiers côte à côte, par exemple dans `C:\medcare\`. Ne travaillez jamais depuis l'intérieur du zip.

---

## Parcours A — Tout voir sur votre ordinateur (gratuit, sans compte)

### 1. Lancer le serveur
Dans `cmd` :
```
cd C:\medcare\medcare-backend
npm install
npm run seed
npm run dev
```
Vous devez lire : `Medcare API prête sur le port 5000 (base : pglite)`. **Laissez cette fenêtre ouverte** : elle fait tourner le serveur.
`npm run seed` crée 8 médecins de démonstration et un administrateur de test (valable en local uniquement).

### 2. Lancer l'application (nouvelle fenêtre `cmd`)
```
cd C:\medcare\medcare-mobile
copy .env.example .env
npm install
npm run web
```
Le fichier `.env` contient déjà `EXPO_PUBLIC_API_URL=http://localhost:5000/api`. (La commande `npm run web` vide le cache à chaque lancement : si vous modifiez `.env`, il suffit de la relancer.) Au bout d'un moment, le site s'ouvre sur **http://localhost:8081** (sinon ouvrez cette adresse vous-même). Le logo s'anime, puis l'écran de bienvenue apparaît.

### 3. Voir l'affichage téléphone
Dans le navigateur, appuyez sur **F12**, puis **Ctrl + Maj + M** (mode appareil mobile), et choisissez un modèle de téléphone.

### 4. Parcours de test
| Rôle | Identifiants | À essayer |
|---|---|---|
| Administrateur | `admin@demo.medcare` / `Demo12345!` | Tableau de bord, onglet Médecins, factures |
| Médecin | `aminatou.bello@demo.medcare` / `Demo12345!` (ou un autre de la liste) | Accueil, rendez-vous, patients, dossier médical |
| Patient | créez un compte via « Je suis patient » | « Consulter un médecin » → symptômes → médecin → créneau → confirmer |

**Pour tester le chat entre deux personnes :** le navigateur partage la session entre les onglets. Connectez le patient dans une fenêtre normale, et le médecin dans une **fenêtre de navigation privée** (Ctrl + Maj + N), ou dans un autre navigateur.
**Notifications :** connectez le patient et le médecin chacun dans sa fenêtre. Quand le patient réserve, la cloche du médecin affiche une pastille ; elle se met à jour toutes les 30 secondes (ou en rechargeant la page). Ouvrez la cloche pour lire le détail.
Essayez aussi les symptômes « douleur dans la poitrine et difficulté à respirer » : l'application doit afficher une alerte et ne proposer aucun médecin.

**Remise à zéro :** arrêtez le serveur (Ctrl + C) et supprimez le dossier `medcare-backend\data`.

**À savoir :** sans clé d'IA, l'orientation utilise des règles simples (mots-clés), pas une vraie IA. L'appel vidéo utilise le service public `meet.jit.si` : il peut être limité ou demander une connexion, selon les règles du moment. Le chat, lui, ne dépend de rien d'extérieur.

### Vérifier un médecin (nouveau parcours, à essayer en local)
1. **Médecin :** « Je suis médecin » → remplissez l'inscription (spécialité, **numéro d'ordre unique**). L'application ouvre directement l'écran **Vérification professionnelle**.
2. Ajoutez les 3 documents obligatoires (carte de l'Ordre, diplôme, pièce d'identité) avec « Choisir un fichier » ou « Photo » ; PDF, JPEG ou PNG, 5 Mo maximum. Pour un essai, n'importe quel PDF ou image convient.
3. Cochez l'autorisation de conservation, puis **Envoyer pour vérification**. Le dossier est alors verrouillé.
4. **Administrateur** (fenêtre privée) : la cloche signale un dossier ; onglet **Médecins** → filtre « À examiner » → **Examiner le dossier** → ouvrez chaque document → **Approuver** ou **Refuser** (le motif est obligatoire pour un refus).
5. Le médecin est notifié. Refusé, il corrige et renvoie ; approuvé, il apparaît dans les orientations des patients. Un administrateur peut aussi **suspendre** un médecin validé (motif obligatoire).

---

## Parcours B — Sur votre téléphone, même Wi-Fi

Le téléphone et l'ordinateur doivent être sur le **même Wi-Fi**. Le serveur (étape A1) doit tourner.

1. Trouvez l'adresse IP de l'ordinateur : `cmd` → `ipconfig` → ligne **Adresse IPv4** de la carte Wi-Fi (par exemple `192.168.1.42`).
2. Dans `medcare-mobile\.env`, remplacez la ligne par : `EXPO_PUBLIC_API_URL=http://192.168.1.42:5000/api` (avec **votre** adresse).
3. Relancez `npm run web` (Ctrl + C d'abord si déjà lancé).
4. Sur le téléphone, ouvrez le navigateur et tapez **http://192.168.1.42:8081** (avec votre adresse).
5. Si rien ne s'affiche, Windows bloque : quand il propose d'autoriser **Node.js** dans le pare-feu, acceptez (réseaux privés).

Limites de ce mode : la caméra et le micro sont refusés par les navigateurs sur une adresse sans HTTPS. Le chat fonctionne, pas la vidéo. Pour tester la vidéo, utilisez le Parcours C.

**Expo Go (application native) :** vous pouvez aussi lancer `npx expo start` et scanner le code QR avec Expo Go. Ce projet est en **Expo SDK 51** ; la version d'Expo Go des magasins n'ouvre en général que le SDK le plus récent (sur iPhone surtout). Si Expo Go refuse le projet, dites-le-moi : il faudra mettre le projet à jour vers un SDK plus récent.

---

## Parcours C — En ligne (base de données + Render + Vercel), gratuit

Architecture : site (Vercel) → serveur (Render) → base de données (Aiven, Neon ou Supabase).

**Limites de l'offre gratuite :** Render se met en veille après ~15 min sans visite (la première requête prend 30 à 60 s). C'est adapté à une démonstration, pas à de vrais patients. De vraies données de santé imposent des obligations légales (consentement, confidentialité, hébergement) à vérifier pour votre pays.

### 1. GitHub : deux dépôts séparés (recommandé)
Créez deux dépôts **privés** : `medcare-api` (contenu de `medcare-backend`) et `medcare-web` (contenu de `medcare-mobile`). Les fichiers `package.json` doivent être **à la racine** de chaque dépôt. Les fichiers `.gitignore` fournis empêchent d'envoyer `node_modules`, `data` et `.env`.
Si vous préférez un seul dépôt avec deux sous-dossiers, il faudra renseigner **Root Directory** dans Render (`medcare-backend`) et dans Vercel (`medcare-mobile`).

### 2. Base de données : Aiven (recommandé ici), ou Neon / Supabase
Le serveur accepte n'importe quelle base PostgreSQL : seule l'adresse de connexion (`DATABASE_URL`) change.

**Avec Aiven** (gratuit, sans carte bancaire, sans date d'expiration) :
1. Créez un compte sur **aiven.io**, puis ouvrez la console.
2. **Create service** → choisissez **PostgreSQL** → plan **Free** → la région proposée la plus proche → donnez un nom (`medcare`) → **Create service**. Il faut attendre quelques minutes que l'état passe à « Running ».
3. Sur la page **Overview** du service, repérez le bloc **Connection information** et copiez le **Service URI** (bouton d'affichage ou de copie). Il ressemble à `postgres://avnadmin:MOT_DE_PASSE@pg-xxxx.aivencloud.com:12345/defaultdb?sslmode=require`. C'est votre `DATABASE_URL`, à garder secrète : elle contient le mot de passe de la base. (Les libellés exacts de la console peuvent varier légèrement ; l'important est de copier l'adresse de connexion complète.)

**À savoir sur l'offre gratuite d'Aiven**
- 1 Go de stockage, 1 processeur, 1 Go de mémoire, sauvegardes incluses. Un seul service PostgreSQL gratuit par compte.
- **Le service s'éteint après une période d'inactivité** (Aiven prévient par email). Il ne se réveille pas tout seul : retournez dans la console et rallumez-le (**Power on**), puis attendez 1 à 2 minutes. Tant qu'il est éteint, l'application affiche des erreurs. Vérifiez l'état à tout moment avec `https://VOTRE-SERVICE.onrender.com/health/db` : `{"status":"ok","db":"ok"}` signifie que la base répond.
- 20 connexions simultanées au maximum : le serveur n'en ouvre que 5 (réglable avec `DB_POOL_MAX`).
- Offre destinée aux petits projets et aux démonstrations, pas à un service utilisé tous les jours par de vrais patients.

**Alternatives**, si Aiven ne convient pas : **Supabase** (500 Mo ; mise en pause après 1 semaine d'inactivité ; choisissez « Session pooler » dans **Connect**) ou **Neon** (se réveille seule après une courte veille). La base gratuite de Render, elle, est supprimée au bout de 30 jours : à éviter.

### 3. Render (serveur)
1. Compte sur **render.com** → connectez GitHub → **New → Web Service** → dépôt `medcare-api`.
2. Runtime **Node** · Build Command `npm install` · Start Command `npm start` · Instance **Free**.
3. Onglet **Environment** → **Add Environment Variable** (une ligne par réglage, nom exact et majuscules) :

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` |
| `DATABASE_URL` | l'adresse de connexion de votre base (Aiven : le « Service URI », avec `?sslmode=require`) |
| `DATABASE_CA` | *facultatif, plus sûr* : le « CA certificate » téléchargeable sur la page Overview d'Aiven. Collez son texte, ou son contenu encodé en base64. Sans lui, la connexion est chiffrée mais l'identité du serveur n'est pas vérifiée |
| `JWT_SECRET` | suite aléatoire de 32+ caractères (voir ci-dessous) |
| `ROOM_SECRET` | une autre suite aléatoire |
| `CORS_ORIGINS` | l'adresse de votre site Vercel, ex. `https://medcare-xxxx.vercel.app` (sans `/` final) |
| `ADMIN_EMAIL` | votre email d'administrateur |
| `ADMIN_PASSWORD` | un mot de passe fort (10+ caractères) |
| `TZ_OFFSET_MIN` | `60` |
| `AUTO_VERIFY_DOCTORS` | **laissez vide**. (`true` valide les médecins SANS contrôle de documents : réservé à des tests rapides, jamais avec de vrais médecins) |
| `ANTHROPIC_API_KEY` | facultatif : active la vraie IA d'orientation |

**Fabriquer `JWT_SECRET` et `ROOM_SECRET` (Windows) :** ouvrez PowerShell, collez `[guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")` puis Entrée. Faites-le deux fois : une suite par secret, deux valeurs différentes.
4. **Create Web Service**. Attendez « Live », puis ouvrez `https://VOTRE-SERVICE.onrender.com/health` : vous devez voir `{"status":"ok"}`. Dans l'onglet **Logs**, une ligne `Medcare API prête…` confirme le démarrage ; en cas d'échec, les variables manquantes y sont listées.

### 4. Médecins de démonstration (facultatif)
Soit ajoutez les 8 médecins de démonstration (déjà validés, sans documents), soit testez le vrai parcours : inscrivez un médecin dans l'application, envoyez-lui des documents d'essai (n'importe quel PDF ou photo PNG/JPEG), puis validez-le en tant qu'administrateur (voir « Vérifier un médecin » plus bas). Dans `cmd`, depuis `medcare-backend` :
```
set "DATABASE_URL=collez-ici-le-service-uri-de-votre-base"
npm run seed -- --ok
```
Les guillemets sont nécessaires (l'adresse peut contenir des `&` ou des `?`). Ces comptes ont un mot de passe connu (`Demo12345!`) : supprimez-les avant toute vraie ouverture.

### 5. Vercel (site)
1. Compte sur **vercel.com** → **Add New → Project** → dépôt `medcare-web`. Framework : **Other** (`vercel.json` fournit tout le reste).
2. **Settings → Environment Variables** : `EXPO_PUBLIC_API_URL` = `https://VOTRE-SERVICE.onrender.com/api` (avec `/api`).
3. **Deployments → Redeploy** : cette valeur est intégrée au site à la construction, le redéploiement est obligatoire.
4. Reportez l'adresse Vercel dans `CORS_ORIGINS` côté Render si ce n'est pas déjà fait.

### 6. Premier essai en ligne
Connexion avec `ADMIN_EMAIL` / `ADMIN_PASSWORD` → onglet **Médecins** (examinez et validez les dossiers) → créez un patient → « Consulter un médecin ». La première action peut attendre une minute si Render dormait.

---

## Parcours D — Générer l'APK (plus tard)
1. Dans `medcare-mobile\eas.json`, remplacez `https://VOTRE-SERVEUR.onrender.com/api` par l'adresse réelle de votre serveur (deux endroits : `preview` et `production`).
2. `npm install -g eas-cli`, puis `eas login` (compte gratuit sur expo.dev).
3. `eas build -p android --profile preview` : produit un APK à installer sur un téléphone. L'offre gratuite impose une file d'attente.
Vos logos et icônes sont déjà intégrés (dossier `branding/` et `scripts/build-brand-assets.py`, voir le guide de modification). Sur Android, vérifiez l'icône sur un vrai téléphone avant de publier.

---

## Dépannage
| Symptôme | Cause probable |
|---|---|
| `npm` ou `node` « n'est pas reconnu » | Node.js non installé, ou fermez et rouvrez `cmd` après l'installation |
| Le site s'ouvre mais la connexion échoue | Serveur éteint, ou `EXPO_PUBLIC_API_URL` absent/incorrect. Après modification de `.env`, relancez `npm run web` |
| Téléphone : page introuvable | Pas le même Wi-Fi, mauvaise adresse IP, ou pare-feu Windows |
| Erreur CORS (console du navigateur) | En ligne : `CORS_ORIGINS` ne correspond pas exactement à l'adresse Vercel (https, sans `/` final) |
| Render : « Could not read package.json » | `package.json` n'est pas à la racine du dépôt : renseignez **Root Directory** |
| Render : le serveur s'arrête au démarrage | Variable manquante ou base injoignable : lisez l'onglet Logs, une ligne « Conseil » explique le plus souvent la cause |
| Aiven : les pages affichent des erreurs après quelques jours | Le service gratuit s'est éteint : rallumez-le dans la console Aiven (Power on), vérifiez `/health/db` |
| « self-signed certificate » dans les Logs | Retirez `DATABASE_CA`, ou collez le bon certificat d'autorité du fournisseur |
| Page blanche sur Vercel | Rechargez avec Ctrl + Maj + R ; sinon copiez les lignes rouges de la console (F12) du **site** Medcare |
| Aucun médecin proposé par l'IA | Aucun médecin validé : lancez le seed, ou examinez et validez un dossier en tant qu'administrateur |

## Ce qui est vérifié, et ce qui ne l'est pas
- **Serveur :** 106 vérifications automatiques de tous les parcours (`npm test`), sur la base embarquée et sur un vrai PostgreSQL 16, y compris la mise à jour d'une base existante.
- **Site web :** se construit et démarre sans erreur dans un navigateur simulé (écran de bienvenue atteint). Le rendu visuel n'a pas été vu dans un vrai navigateur.
- **Non testé :** l'application native sur un vrai téléphone, l'appel vidéo en conditions réelles, la vraie IA (nécessite votre clé), et l'hébergement sur Render/Vercel/Neon avec vos comptes.

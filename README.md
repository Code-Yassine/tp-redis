# TP Redis — API de produits

API Express pour importer le catalogue DummyJSON dans MongoDB et mettre en cache les pages demandées avec Redis.

## Démarrage local

Installer Node.js 22 ou 24 et Docker. Dans le dossier du projet, lancer les commandes suivantes. Si MongoDB et Redis fonctionnent déjà sur leurs ports par défaut, passer les deux commandes Docker.

```bash
docker run -d --name tp-mongo -p 127.0.0.1:27017:27017 mongo:7
docker run -d --name tp-redis -p 127.0.0.1:6379:6379 redis:7
npm install
npm start
```

Les variables MONGO_URL et REDIS_URL permettent de changer les adresses de connexion. Le serveur écoute sur http://127.0.0.1:3000.

## Vérification dans un second terminal

```bash
curl -X POST http://127.0.0.1:3000/seed/products
curl -X POST http://127.0.0.1:3000/seed/products
curl "http://127.0.0.1:3000/products?limit=2&skip=0"
curl "http://127.0.0.1:3000/products?limit=2&skip=0"
curl "http://127.0.0.1:3000/products?limit=2&skip=2"
```

1. GET ou POST /seed/products récupère tous les produits via https://dummyjson.com/products?limit=0. Dans tp_redis.products, un index unique sur id et des opérations upsert avec $setOnInsert préservent les produits existants. received indique le nombre reçu et inserted le nombre ajouté. À catalogue inchangé, le deuxième import ajoute zéro produit.
2. GET /products trie les produits par id croissant. skip ignore les premiers éléments (0 par défaut). limit fixe la taille maximale de la page (10 par défaut). Un paramètre invalide renvoie HTTP 400.
3. Avec un cache vide, la première lecture renvoie MISS depuis MongoDB. La même URL renvoie HIT depuis Redis pendant cinq minutes. La page suivante a sa propre clé et renvoie MISS au premier accès.
4. La réponse contient products, skip, limit, cache et duration. La durée en millisecondes est recalculée à chaque lecture avant envoi. La clé associe la version du catalogue à l’URL complète. Chaque import qui ajoute des produits change la version pour écarter les anciennes pages.

## Test automatisé

Lancer `npm test` après installation. Le test envoie de vraies requêtes HTTP à Express avec des doublures en mémoire pour DummyJSON, MongoDB et Redis. Il vérifie aussi qu’un HIT évite une lecture MongoDB et qu’une page vide est invalidée après import.

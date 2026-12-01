1. setup `.env` copy `.env.example` into `.env`

   1. replace BETTER_AUTH_SECRET and URL
   2. setup mixcloud information
   3. change export settings
   4. set UID and GID via `id -u` and `id -g` respectiely

2. `docker compose up -d --build`
3. run `./scripts/run-migrations`
4. run `./scripts/create-admin`

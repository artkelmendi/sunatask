# SunaTask

Tabela Kanban e ekipit të dizajnit të SunaSport. Hap [demonstrimin](https://artkelmendi.github.io/sunatask/?demo=1) ose hap `docs/index.html` në shfletues për të provuar krijimin, caktimin, lëvizjen dhe përfundimin e detyrave. Demonstrimi përdor detyra shembull dhe i ruan ndryshimet në shfletuesin aktual.

## Tabela e përbashkët

GitHub Pages shërben ndërfaqen nga `main /docs`. Cloudflare Worker lexon dhe përditëson `tasks.json` në depon private `artkelmendi/sunatask-data`. Skedari fillon me `[]` dhe ndryshimet ruhen si commits. Tabela nuk përdor databazë.

1. Krijo një [token GitHub me leje të kufizuara](https://github.com/settings/personal-access-tokens/new) për vetëm `sunatask-data`, me **Contents → Read and write**.
2. Hyr në Cloudflare dhe nga dosja e projektit ekzekuto:

   ```sh
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put TEAM_PASSWORD
   ```

   Nëse do qasje me fjalëkalim, vendos një fjalëkalim të përbashkët të rastësishëm me të paktën 12 shenja. Për qasje të hapur, lëre pa `TEAM_PASSWORD`. Opsioni «Më mbaj mend» ruan një seancë të nënshkruar për 90 ditë në shfletues.
3. Vendos adresën HTTPS të Worker-it në `docs/config.js` dhe publiko ndryshimin në `main`. Krijo një detyrë dhe verifikoje në një shfletues të dytë.

Adresa e Worker-it mund të publikohet me ndërfaqen. Vlerat e `GITHUB_TOKEN` dhe `TEAM_PASSWORD` ruhen si sekrete të Worker-it. Kur token-i GitHub skadon, përditëso sekretin `GITHUB_TOKEN`.

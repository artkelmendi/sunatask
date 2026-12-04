# SunaTask

Tabela Kanban e ekipit të dizajnit të SunaSport. Hap [demonstrimin](https://artkelmendi.github.io/sunatask/?demo=1) ose hap `docs/index.html` në shfletues për të provuar krijimin, caktimin, lëvizjen dhe përfundimin e detyrave. Demonstrimi përdor detyra shembull dhe i ruan ndryshimet në shfletuesin aktual.

## Tabela e përbashkët

GitHub Pages shërben ndërfaqen nga `main /docs`. Aplikacioni lexon dhe përditëson `tasks.json` në depon private `artkelmendi/sunatask-data` përmes GitHub API. Skedari fillon me `[]` dhe ndryshimet ruhen si commits. Tabela nuk përdor databazë.

1. Si pronar i depos, hap [formularin e çelësit të ekipit](https://github.com/settings/personal-access-tokens/new?name=SunaTask&target_name=artkelmendi&expires_in=90&contents=write).
2. Te **Repository access** zgjidh **Only select repositories** dhe vetëm **sunatask-data**. Te **Permissions**, verifiko **Contents → Read and write**, pastaj kliko **Generate token**.
3. Ndaje çelësin privatisht me ekipin. Secili hap [SunaTask](https://artkelmendi.github.io/sunatask/), vendos çelësin dhe zgjedh «Më mbaj mend në këtë pajisje» për ta ruajtur në shfletues. Një çelës mjafton për ekipin.

Kur çelësi skadon ose duhet zëvendësuar, krijo një të ri me të njëjtat leje. Opsioni i daljes heq çelësin nga shfletuesi.

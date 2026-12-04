# SunaTask

SunaSport’s design team Kanban board. Open the [demo](https://artkelmendi.github.io/sunatask/?demo=1) or `docs/index.html` to try creating, claiming, moving, and completing tasks. Demo changes stay in the current browser.

## Shared board

Open [SunaTask](https://artkelmendi.github.io/sunatask/) and enter the team password. **Remember me on this device** keeps the session for 90 days. Signing out clears it from the browser. Tasks can start unassigned and be claimed by Arti or Egonisi.

- Select **Mark done** on an active card or in the task details. The task moves to **Done**, and the completion is recorded in **History** with its timestamp. Reopening a task preserves the history entry.
- Add optional photos or website links in the task details. Each task can have up to five attachments, with photos up to 8 MB each and 16 MB in one save. Team photos are shared with signed-in users. Demo photos last until the page reloads.

GitHub Pages serves the interface from `main /docs`. The Sites service stores shared tasks in a private R2 file called `tasks.json`. Publish the service after updating its `TEAM_PASSWORD` secret. Changing the password expires existing sessions.

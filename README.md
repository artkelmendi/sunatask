# SunaTask

SunaSport’s design team Kanban board.

## Shared board

Open [SunaTask](https://artkelmendi.github.io/sunatask/) and enter the team password once per browser. Signing out clears the saved session. Tasks can start unassigned and be claimed by Arti or Egonisi.

- Select **Mark done** on an active card or in the task details. The task moves to **Done**, and the completion is recorded in **History** with its timestamp. Reopening a task preserves the history entry.
- Select **Clear Done** to remove completed cards from the board and keep their details and attachments in **History**. To bring a cleared task back, open it in **History**, choose **To do** or **In progress**, and save.
- Add optional photos or website links in the task details. Each task can have up to five attachments, with photos up to 8 MB each and 16 MB in one save. Team photos are shared with signed-in users.

GitHub Pages serves the interface from `main /docs`. The Sites service stores shared tasks in a private R2 file called `tasks.json`. Publish the service after updating its `TEAM_PASSWORD` secret. Changing the password expires existing sessions.

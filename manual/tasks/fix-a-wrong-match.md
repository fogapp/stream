---
title: Fix a title Stream couldn't identify
summary: Pick the right film or show for a file Stream wasn't sure about, so it gets its name, artwork and details.
audience: admin
routes: ["/needs-match"]
---

When Stream isn't sure what a file is, it doesn't guess. The file still
plays under its file name, and it waits in **Needs match** with the
candidates Stream considered.

1. Open [Needs match](/needs-match).
2. Find the title. If none of the candidates is right, search TMDB again
   under **Search TMDB**, with a **Year** if the name is common.
3. Pick the right one. Stream fetches its details again; for a show it
   also refiles the episodes.

No candidates? Try a different spelling, or drop the year.

**Shows filed from several folders** are listed on the same page. Each
plays as one show, with every copy of an episode to choose from. To keep
only one copy, remove the others in Sonarr.

This needs a TMDB key in
[Settings › Integrations](/settings?tab=integrations).

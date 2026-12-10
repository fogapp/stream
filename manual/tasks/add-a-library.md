---
title: Add a library
summary: Point Stream at a folder of films, shows, home videos or YouTube channels, and let it scan.
audience: admin
routes: ["/settings?tab=libraries"]
---

A library is one kind of video and the folders that hold it. Stream only
ever reads those folders.

## On fog: from a folder fog already mounts

Fog mounts the household's Movies, TV, Videos and YouTube folders into
Stream. Until a library reads one, it's offered under **Folders from Fog**.
Without fog, there is no such list: add the folder by hand.

1. Open [Settings › Libraries](/settings?tab=libraries).
2. Under **Folders from Fog**, choose **Add as …** beside the folder, or
   **Add to …** to join a library you already have.
3. The first scan starts on its own. The library says **Scanning now…**
   until it's done.

## By hand

1. Open [Settings › Libraries](/settings?tab=libraries) and choose
   **Add a library**.
2. Give it a **Name** and pick its **Kind**. Lay out the folders as the
   kind expects:
   - **Movies**: one film per folder or file, `Heat (1995)/Heat (1995).mkv`.
   - **TV shows**: `Show / Season 01 / S01E01`, as Sonarr and Plex lay
     them out.
   - **Home videos**: your own clips in any folders, placed in time by
     when they were taken.
   - **Channels**: a folder per channel, as yt-dlp lays them out.
   - **Live**: no folders; cameras and web streams are added by address on
     the library's own page.
3. Add each folder by its path inside Stream. On fog that starts `/media`;
   without fog it's wherever you mounted the folder into Stream's
   containers. A folder Stream can't see isn't saved.
4. Set the **Metadata language** if it isn't English, then **Save**.

Titles get their names, artwork and episode lists from TMDB, which needs a
key in [Settings › Integrations](/settings?tab=integrations). Without one,
everything still plays under its file name.

## Removing one

Removing a library forgets its files' watch history. The files themselves
are untouched.

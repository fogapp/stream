---
title: Connect Stream to other apps
summary: Connect Hook, Glass, think and Relay on Stream's Integrations tab in fog, and services like TMDB and Sonarr in Stream's own settings.
audience: operator
routes: ["/settings?tab=integrations"]
---

There are two kinds of connection, set up in two places.

## Apps on this server, in fog

Nobody copies a key: fog asks the other app for one, gives it to Stream, and
redeploys it.

1. In fog, open Stream's page and its **Integrations** tab.
2. Connect what you want:
   - **Hook › Library**: search in Stream can ask Hook for films and shows
     you don't have yet. A telescope appears beside the search field once
     Stream redeploys.
   - **Glass › Monitoring**: Stream's requests, errors, logs and profiles
     show up in Glass.
   - **think › Compute**: the household's other machines convert video when
     one has room. They then appear in
     [Settings › Transcoders](/settings?tab=transcoders), marked
     **Provided by think**.
   - **Relay › Client**: a screen being played to starts at once, instead of
     within a couple of seconds.

Other apps connect to Stream the same way, on their own Integrations tab:
Stream offers **Library** (Hook tells Stream about files it delivered, starts
scans, and reads the catalog) and **Viewing** (read-only: what's playing,
next and new, for a start page).

## Services outside fog, in Stream

TMDB, Sonarr and Radarr, Immich, OpenSubtitles, Trakt and Whisper are set
up in [Settings › Integrations](/settings?tab=integrations), each with its
own key and a button to test it. Keys are stored encrypted and never shown
again. Moving from Plex is its own section,
[Settings › Import from Plex](/settings?tab=plex).

---
title: Connect Stream to other apps
summary: Connect Hook, Glass, think and Relay (on fog's Integrations tab, or by setting variables without fog), and services like TMDB and Sonarr in Stream's own settings.
audience: operator
routes: ["/settings?tab=integrations"]
---

There are two kinds of connection: the household's other apps, and
services outside it.

## The household's apps, on fog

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

Hook can also be connected from Stream: its card in
[Settings › Integrations](/settings?tab=integrations) has a **Connect**
button when fog's operator is the one looking. It opens the same page in
fog, asks you to confirm, and brings you back once Stream has redeployed.

Other apps connect to Stream the same way, on their own Integrations tab:
Stream offers **Library** (Hook tells Stream about files it delivered, starts
scans, and reads the catalog) and **Viewing** (read-only: what's playing,
next and new, for a start page).

## The household's apps, without fog

Without fog, Stream reads where each app is, and its key, from variables
set on Stream's containers, the web server, the job worker and the
transcoder alike. Ask the other app for a key of Stream's own, set them,
and restart Stream.

| To use | Set |
|---|---|
| Hook, to ask for what you don't have | `HOOK_URL`, `HOOK_API_TOKEN` |
| Glass, for requests, errors and logs | `GLASS_URL`, `GLASS_API_KEY` |
| think, for the household's machines | `THINK_URL`, `THINK_API_KEY` |
| Relay, so a screen starts at once | `RELAY_URL`, `RELAY_USERNAME`, `RELAY_PASSWORD`, `RELAY_TOKEN_KEY` |

An app Stream has no address for is simply not used: nothing breaks
without it.

## Services outside the household, in Stream

TMDB, Sonarr and Radarr, Immich, OpenSubtitles, Trakt, Whisper and web
search (your own SearXNG) are set up in [Settings › Integrations](/settings?tab=integrations), each with its
own key and a button to test it. Keys are stored encrypted and never shown
again. Moving from Plex is its own section,
[Settings › Import from Plex](/settings?tab=plex).

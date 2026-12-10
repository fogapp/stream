---
title: Stream
summary: The household's video player. Films, shows, YouTube channels, home videos and live cameras, played from the home network at original quality.
audience: member
routes: ["/"]
---

Stream plays the video the household already has: films, shows, home videos,
the YouTube channels it follows, and live cameras and web streams. It plays
them in a browser, on a TV, or on the Apple TV app, at original quality
whenever the screen can take it.

Stream is a player, not a downloader. It reads the folders Sonarr, Radarr or
anything else put down, and never writes into them. The one thing it fetches
itself is YouTube, into a folder you choose.

## Its parts

- **Home**: what to watch next, what's new, and each library.
- **Libraries**: one per kind of video: Movies, TV shows, Home videos,
  Channels (YouTube) and Live (cameras and web streams). An admin adds them
  in [Settings › Libraries](/settings?tab=libraries).
- **Grid**: channels made from your own library on a schedule, so there's
  always something on. On the [Live](/live) page.
- **Profiles**: whose watch history counts, with their own ratings limit.
  [Settings › Profiles](/settings?tab=profiles).
- **Screens**: any browser can be played to from another, or by an
  assistant: "play Severance in the living room".
- **Downloads**: films and episodes kept on a device to watch offline.
  The [Downloads](/downloads) page.
- **Playback**: for admins, whether playback is healthy, and why each play
  went the way it did. The [Playback](/playback) page.

## Alongside the other apps

- **Hook** gets what you ask for. Search in Stream can ask Hook for a film
  or show you don't have yet, and Hook tells Stream when it has arrived.
- **Glass** shows Stream's requests, errors and logs.
- **think** lends the household's other machines for converting video.
- **Relay** makes a screen start playing the moment it's asked, instead of
  within a couple of seconds.

Each is connected on Stream's Integrations tab in fog. See
[Connect Stream to other apps](tasks/connect-other-apps.md).

## Who can do what

Members watch, keep their own history, and download. Admins also manage
libraries, profiles, YouTube, transcoders and the Playback page. Guests
from a paired household can watch, read-only. Who is an admin follows
your role in fog: operators are Stream's admins.

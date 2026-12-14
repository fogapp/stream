---
title: Troubleshooting
summary: What to do when a library is empty, a title won't play or starts slowly, a screen or TV can't be reached, or Settings has a dot on it.
audience: member
routes: ["/playback", "/settings?tab=jobs"]
---

## A library is empty, or its titles say they're missing

**Why**

- **Stream can't read the folder.** Most often a network share that isn't
  mounted, or that the server lost. The settings cog has a dot, and
  [Settings › Libraries](/settings?tab=libraries) says "Can't read the
  folder for" the library. While it can't read a folder, Stream marks
  nothing in it missing.
- **The files were moved or deleted.** A file that's gone is marked
  missing, not forgotten. If it comes back, even somewhere else in the
  library, it keeps its watch history, because Stream knows a file by its
  contents, not its path. A file missing for 30 days is forgotten.
- **The library hasn't been scanned yet.** It says **Not scanned yet**.

**Fix**

1. Check the folder is there for Stream to read. On fog, check the share
   it lives on is mounted: fog lists a share that isn't among its issues.
   Without fog, check the folder is mounted into Stream's containers, and
   the share under it is mounted on the machine.
2. Scan the library again: in the sidebar, open the library's menu and
   choose **Scan library files**.

## Titles show file names instead of names and artwork

**Why**

- **No TMDB key.** Without one, everything plays under its file name.
- **Stream wasn't sure what the file is**, and didn't guess.

**Fix**

- Add a TMDB key in [Settings › Integrations](/settings?tab=integrations),
  and test it.
- Pick the right title in [Needs match](/needs-match). See
  [Fix a title Stream couldn't identify](tasks/fix-a-wrong-match.md).

## A film won't start

**Why**

- **The transcoder isn't running.** Anything that has to be converted, even
  just repackaged, can't start without it; a file that plays directly still
  does. The [Playback](/playback) page's **Optimize backlog** card says
  "The transcoder isn't running".
- **The file is damaged** or in a form nothing can convert. The file's own
  page, from the title's details, says what Stream found when it examined
  it.
- **The screen refused every way Stream tried.** Stream tries the next way
  at once when one fails, so this is rare.

**Fix**

1. Open the [Playback](/playback) page. **Plays that ended on an error**
   links to each failed play and why it failed.
2. If the transcoder isn't running, start it. On fog, open Stream's page
   and restart it: the transcoder is one of Stream's processes, and its
   logs are on the same page. Without fog, start Stream's transcoder
   (`bin/transcoder`, a container of its own beside the web server) and
   read its log.
3. For a damaged file, replace it where it came from, in Sonarr or Radarr.

## Playback is slow to start, or stutters

**Why**

- **The video is being converted live**, the slowest way to play.
- **Converting is in software**, because the transcoder can't see the
  server's GPU.
- **The network to that screen is slow.** The same file plays well on
  other screens.

**Fix**

- On the [Playback](/playback) page, **Live conversions** lists the files
  converted most. Optimize them, so they play from a copy made ahead of
  time.
- Give Stream's transcoder the server's GPU, `/dev/dri/renderD128`: it
  converts in hardware by itself once it can see it. Without fog, pass the
  device into the transcoder's container. On fog, add it to the
  transcoder process's devices in Stream's spec, and approve it. Fog's
  [home network and devices](https://github.com/fogapp/fog/blob/main/docs/lan-and-devices.md)
  page says how.
- Let another machine convert: a Mac in
  [Settings › Transcoders](/settings?tab=transcoders), or the household's
  machines by connecting think. See
  [Connect Stream to other apps](tasks/connect-other-apps.md).

## A screen isn't offered under Play on another screen

**Why**

- **The screen isn't set to be played to.** It's a setting of that
  browser, so a new browser or a cleared one starts with it off.
- **The screen is asleep or Stream isn't open on it.** Only screens
  listening now are offered.

**Fix**

On the screen, open [Settings › Viewing](/settings?tab=viewing), turn on
**Let this browser be played to**, and give it a name. See
[Play on another screen](tasks/play-on-another-screen.md).

## A TV's code doesn't work

**Why**

- **The code ran out.** A code works for ten minutes; the TV then shows a
  new one.
- **It was typed wrong.** Codes look like `ABCD-EFGH`.

**Fix**

Scan the QR code on the TV instead of typing, or type the code the TV shows
now. See [Sign in a TV](tasks/sign-in-a-tv.md).

## The YouTube download folder won't save

**Why**

- **"Not found on this server"**: Stream can't see the folder.
- **"It must be writable"**: Stream can see it but can't write to it.

**Fix**

- **On fog**, use the YouTube folder fog mounts at `/media/youtube`. If it
  isn't offered, check that Stream's spec in fog mounts it. If it can't be
  written, check the share it lives on is mounted and Stream's files there
  may be written; fog lists a share that isn't mounted among its issues.
- **Without fog**, mount a folder into Stream's containers that isn't
  read-only, and that the user Stream runs as may write to.

## The settings cog has a dot

**Why**

Something in Settings wants a look: a library whose folder Stream can't
read, or, for admins, a background job whose last run failed.

**Fix**

Open the cog's menu: the section marked is where to look. For a failed
job, [Settings › Background jobs](/settings?tab=jobs) shows its recent
runs and can run it again. A later run that succeeds clears the dot.

## There's no telescope beside search

**Why**

Hook isn't connected, so search can't ask for films and shows you don't
have. Without Hook, there is no telescope: nothing is wrong.

**Fix**

On fog, press **Connect** on Hook's card in
[Settings › Integrations](/settings?tab=integrations), or connect
**Hook › Library** on Stream's Integrations tab in fog. The
telescope appears once Stream redeploys. Without fog, set `HOOK_URL` and
`HOOK_API_TOKEN` on Stream and restart it. See
[Connect Stream to other apps](tasks/connect-other-apps.md).

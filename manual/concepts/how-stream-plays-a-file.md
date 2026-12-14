---
title: How Stream plays a file
summary: Why one file plays instantly and another converts; the ladder from direct play to a live conversion, and where conversions run.
audience: admin
routes: ["/playback", "/settings?tab=transcoders"]
---

Each time someone presses Play, Stream picks the cheapest way the screen in
front of them can play the file, from this ladder:

1. **Direct play**: the file as it is. Original quality, no work.
2. **Repackage**: the same video and sound in a container the screen
   understands. Nearly free.
3. **Convert the sound only**, when the screen can't play the audio.
4. **An optimized version**: a copy converted ahead of time, in quiet
   hours, for files that would otherwise convert on every play.
5. **Convert the video live**: the last resort, and the slowest to start.
   Stream records why it was needed.

Stream decides from what it learned when it scanned the file, so pressing
Play never waits on the file being examined.

## When a way fails

When a file fails to play one way on a kind of device, Stream tries the next
way at once, and skips the way that failed on that kind of device next time.
The [Playback](/playback) page lists what it has learned.

A device that can't play sound (headphones unplugged, a stuck audio driver)
isn't the file's fault. Stream tries once more the same way, then says to
check the device's sound output, and remembers nothing.

## Where converting happens

Repackaging always happens on this server. Converting can also run on other
machines listed in [Settings › Transcoders](/settings?tab=transcoders),
such as a Mac with Apple's media engine, or the household's machines that
think provides. Hardware encoders are chosen first.

On this server, Stream converts in hardware when its transcoder can see the
server's GPU, and in software until then.

## The Playback page

The top of the [Playback](/playback) page answers "is playback healthy?"
with a card for each check, each with what to do and a link to the rows
behind it:

- **Plays that ended on an error**, aiming for under 1%.
- **Live conversions**, and how many an optimized version could have
  spared.
- **Start-up speed**, for each way of playing.
- **Optimize backlog**: whether the transcoder is running, which optimized
  versions failed, and how full their space is.
- **Live streams**, when there are cameras or web streams: which are
  offline.

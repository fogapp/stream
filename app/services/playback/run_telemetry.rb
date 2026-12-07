# typed: strict
# frozen_string_literal: true

module Playback
  # What the transcoder decides, reported to Glass (PROPOSAL §0.4, "legible
  # and reliable"). Each launch, pause, resume and give-up is a structured
  # event (Rails.event: a log line in Glass whose attributes can be
  # filtered on, `@session:…`) and a counter; how fast each run is making
  # film is a distribution, sampled every tick.
  #
  # Without it a stall in production couldn't be told apart: a run reading
  # at real time because it was tuned ahead, one held back for a slow share,
  # and an encoder that couldn't keep up all looked the same from web
  # (docs/APPLETV_STALLS.md).
  module RunTelemetry
    extend T::Sig

    # Why a run was started.
    class Reason < T::Enum
      include ApplicationEnum

      enums do
        # The session's first run.
        Start = new("start")
        # Asked for somewhere the run going wouldn't reach soon: replaced.
        Seek = new("seek")
        # The run before it had exited without failing (finished, or reaped).
        Restart = new("restart")
        # The run before it failed (Supervisor#fail_run): once more.
        Retry = new("retry")
        # A channel tuned ahead put on screen: again from its frontier, at
        # the pace of a play rather than a tuned-ahead one (Supervisor#watching).
        Watched = new("watched")
        # Falling behind its player on this CPU: again from its frontier
        # with a faster preset (EncodeSpeed).
        Faster = new("faster")
      end
    end

    # Seconds of wall time a speed sample needs: shorter is mostly noise
    # from GOPs landing in bursts.
    SAMPLE_AT_LEAST = 4.0

    class << self
      extend T::Sig

      sig do
        params(session: PlaybackSession, run: Supervisor::Run, reason: Reason, encoder: String, placement: String,
          node: T.nilable(String)).void
      end
      def launched(session, run, reason:, encoder:, placement:, node: nil)
        pace = run.pace
        tags = { reason: reason.serialize, placement: placement, standby: pace.standby.to_s, converting: run.video.to_s }
        Glass.increment("transcoder.launches", tags: tags)
        notify("transcoder.launch", run, reason: reason.serialize, placement: placement, node: node, encoder: encoder,
          method: session.method_enum.serialize, start_gop: run.start_gop, start_seconds: start_seconds(run),
          converting: run.video, throttled: pace.throttled, rate: pace.rate, burst: pace.burst, standby: pace.standby,
          slow_share: pace.slow?, headroom: pace.headroom&.round(2), share_mbps: megabits(pace.share_speed),
          bitrate_mbps: megabits(pace.bitrate))
      end

      # Paused far ahead of its player (Supervisor#throttle).
      sig { params(run: Supervisor::Run, ahead_ms: Integer).void }
      def paused(run, ahead_ms:)
        Glass.increment("transcoder.pauses", tags: { standby: run.pace.standby.to_s })
        notify("transcoder.pause", run, ahead_seconds: (ahead_ms / 1000.0).round(1), frontier: run.frontier)
      end

      # Let go again: the player neared it (`throttle`), or asked for a GOP
      # (`request`).
      sig { params(run: Supervisor::Run, why: String, paused_for: Float).void }
      def resumed(run, why:, paused_for:)
        Glass.increment("transcoder.resumes", tags: { why: why })
        notify("transcoder.resume", run, why: why, paused_seconds: paused_for.round(1), frontier: run.frontier)
      end

      # The session's waiting requests are told it failed.
      sig { params(session_id: String, variant: Integer, message: String).void }
      def gave_up(session_id, variant, message)
        Glass.increment("transcoder.give_ups")
        Rails.event.notify("transcoder.give_up", session: session_id, variant: variant, message: message)
      end

      # How many times real time the run made film since its last sample,
      # as a distribution tagged by what limits it: readrate (throttled,
      # standby) or the encoder (converting). Skipped while paused, at the
      # end of the film, and over too short a window. Returns the speed
      # recorded, if one was.
      sig { params(run: Supervisor::Run, now: Float).returns(T.nilable(Float)) }
      def sample_speed(run, now:)
        plan = run.plan
        return nil if plan.nil?

        made_ms = plan.gop_start_ms([ run.advance_frontier(plan.gop_count), plan.gop_count - 1 ].min).to_f
        mark = run.speed_mark
        run.speed_mark = [ made_ms, now ]
        return nil if mark.nil? || run.paused || run.frontier >= plan.gop_count

        film_ms, at = mark
        wall = now - at
        return nil if wall < SAMPLE_AT_LEAST || made_ms < film_ms

        speed = ((made_ms - film_ms) / 1000.0 / wall).round(2).to_f
        pace = run.pace
        Glass.histogram("transcoder.speed", speed, unit: "x", tags: { converting: run.video.to_s, throttled: pace.throttled.to_s,
          standby: pace.standby.to_s, placement: run.handle.remote? ? "remote" : "local" })
        speed
      end

      private

      sig { params(name: String, run: Supervisor::Run, payload: T.untyped).void }
      def notify(name, run, **payload)
        Rails.event.notify(name, session: run.session_id, variant: run.variant, **payload.compact)
      end

      sig { params(run: Supervisor::Run).returns(T.nilable(Float)) }
      def start_seconds(run)
        plan = run.plan
        plan && (plan.gop_start_ms(run.start_gop) / 1000.0).round(1).to_f
      end

      sig { params(bytes_per_second: T.nilable(Float)).returns(T.nilable(Float)) }
      def megabits(bytes_per_second)
        bytes_per_second && (bytes_per_second * 8 / 1_000_000.0).round(1).to_f
      end
    end
  end
end

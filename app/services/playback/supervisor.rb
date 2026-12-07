# typed: strict
# frozen_string_literal: true

module Playback
  # The transcoder process's brain (PROPOSAL §3.2, §6.3): one ffmpeg run per
  # streaming session, started where the viewer is and restarted when they
  # seek somewhere it won't reach soon. Runs are stopped when their session
  # ends or goes quiet, and the cache is kept inside its budget. A session
  # placed on a remote transcoder is supervised the same way, through
  # TranscodeRun rows its worker picks up (Runner); if that node goes quiet
  # the session carries on here.
  class Supervisor
    extend T::Sig

    # A requested GOP the live run will reach within this long is waited
    # for; further off, the run starts again there (docs/PERF_PROPOSAL.md
    # › P16). A restart costs about this much before its first GOP.
    WAIT_FOR = 1.0
    # What a run starting on a far GOP is assumed to cover before it has
    # produced anything to measure: the next segment or two, not a seek.
    # In film time, or in GOPs if that's further: a film's GOPs can be ten
    # seconds each, and a run slow to start (a cold file on the NAS) was
    # killed for the fragment after its first, then started again for the
    # one it had been about to make.
    STARTING_REACH_MS = 10_000
    STARTING_REACH_GOPS = 2
    # A resend (Signal) for another GOP than the session last asked for, this
    # soon after, is a request the player has given up on: it was answered
    # by moving the run away from where the viewer now is, and the two
    # fought over ffmpeg until the abandoned one timed out (§6, baseline).
    SUPERSEDED_FOR = 10.0
    # A session nobody has fetched from in this long has its run stopped.
    IDLE = T.let(2.minutes, ActiveSupport::Duration)
    # A run asked for a GOP it hasn't made, and making nothing at all for
    # this long, is stuck (a stalled NAS read, a hung decoder or GPU):
    # killed and started again. Before
    # its first output it gets longer: opening a cold file over the share.
    STALL_AFTER = 10.0
    FIRST_OUTPUT_WITHIN = 25.0
    # How often, between ticks, the runs here are looked at for an exit or
    # a stall (check_local).
    CHECK_EVERY = 1.0
    # A run that failed is started again once; a second failure this soon
    # after is the session's (transcode_error), not a hiccup.
    RETRY_WINDOW = 120.0
    # A run this far past what the player last asked for is paused (SIGSTOP)
    # until the player catches up to within the second (SIGCONT), or asks
    # for something further. -readrate
    # alone let a run make the rest of the film at twice real time.
    # Above every player's own buffer goal (the web's 60 s, the Apple TV's
    # 60 s: docs/APPLETV_STALLS.md › R4), so a player keeping its buffer
    # full never finds itself at the run's frontier.
    AHEAD_PAUSE_MS = 180_000
    AHEAD_RESUME_MS = 120_000

    # The last place a session (or one of its versions) asked for, and when.
    class Wanted < T::Struct
      const :gop, Integer
      const :at, Float
    end

    # A restart held back a moment, in case a later request supersedes it.
    class Pending < T::Struct
      const :session_id, String
      const :variant, Integer
      const :gop, Integer
      const :due, Float
      # When it was first held back for a cold run on its share (hold_for_share).
      const :held_since, T.nilable(Float), default: nil
    end

    # A live session, the version of it asked for, and its segment plan:
    # what a run is started from (prepare).
    class Prepared < T::Struct
      const :session, PlaybackSession
      const :version, Variants::Variant
      const :plan, SegmentPlan
    end

    # What a tick needs of each running session, in one read.
    class Seen < T::Struct
      # Ended, or gone quiet (and not tuned ahead): its runs are stopped.
      const :quiet, T::Boolean
      const :standby, T::Boolean
      const :position_seconds, Float
      const :start_position_seconds, T.nilable(Float)
    end

    # A channel tuned ahead waits while a run someone is watching is still
    # cold on the same slow share — until it has made this many GOPs, or
    # for at most HOLD_AT_MOST (docs/APPLETV_STALLS.md › R1).
    COLD_GOPS = 3
    HOLD_AT_MOST = 15.0
    HOLD_EVERY = 1.0

    sig do
      params(encoder: Encoders::Kind, log: T.proc.params(message: String).void, debounce: Float).void
    end
    def initialize(encoder: Encoders.kind, log: ->(message) { Rails.logger.info("[transcoder] #{message}") }, debounce: 0.0)
      @profile = T.let(Encoders::Profile.local(encoder), Encoders::Profile)
      @log = log
      @runs = T.let({}, T::Hash[String, Run])
      @wanted = T.let({}, T::Hash[String, Wanted])
      @pending = T.let({}, T::Hash[String, Pending])
      # How long a restart waits for a later one to replace it (bin/transcoder
      # sets 50 ms; specs start at once).
      @debounce = debounce
      @running_ids = T.let(Set.new.freeze, T::Set[String])
      # Where each stream's player last had to ask (its directory: GOP),
      # replaced whole so the sweep's thread reads a snapshot.
      @asked = T.let({}.freeze, T::Hash[String, Integer])
      @sweep = T.let(CacheSweep.new(running: -> { @running_ids }, asked: -> { @asked }), CacheSweep)
      @publishing = T.let(RunPublishing.new, RunPublishing)
      # When each run key last failed (monotonic): one restart, then the error.
      @failed_at = T.let({}, T::Hash[String, Float])
      @checked_at = T.let(nil, T.nilable(Float))
      # The loop answering web's requests and the housekeeping thread
      # (bin/transcoder) share the runs: one at a time. Housekeeping takes
      # it a step at a time, and reads the database outside it, so a seek
      # waits behind one step of a tick at most, never a whole one.
      @lock = T.let(Monitor.new, Monitor)
    end

    sig { returns(T::Hash[String, Run]) }
    attr_reader :runs

    # Make sure something is producing this GOP of this session (or of one
    # of its smaller versions). A resend for somewhere the session has since
    # stopped asking for is ignored. A restart that has to happen waits
    # @debounce for a later request to replace it; a first start doesn't.
    sig { params(session_id: String, gop: Integer, variant: Integer, resent: T::Boolean).void }
    def request(session_id, gop, variant = 0, resent: false)
      return if Cache.gop_ready?(session_id, gop, variant)

      @lock.synchronize { request_held(session_id, gop, variant, resent: resent) }
    end

    # A channel tuned ahead (standby), from a slow share on which a run
    # someone is watching hasn't made its first GOPs yet: held back a
    # moment, so the one on screen has the share to itself while it starts.
    # Held at most HOLD_AT_MOST, then started whatever.
    sig { params(session: PlaybackSession, variant: Integer, gop: Integer, held_since: T.nilable(Float)).returns(T::Boolean) }
    def hold_for_share(session, variant, gop, held_since: nil)
      return false unless session.standby

      now = monotonic
      return false if held_since && now - held_since >= HOLD_AT_MOST

      pace = Pace.for(session)
      return false unless pace.slow? && cold_on?(T.must(pace.root), except: session.id)

      @pending[key(session.id, variant)] = Pending.new(session_id: session.id, variant: variant, gop: gop, due: now + HOLD_EVERY,
        held_since: held_since || now)
      true
    end

    # Some run on this root that someone is watching is still starting.
    sig { params(root: String, except: String).returns(T::Boolean) }
    def cold_on?(root, except:)
      @runs.values.any? do |run|
        run.session_id != except && !run.pace.standby && run.pace.root == root && !run.handle.remote? && run.handle.alive? &&
          run.advance_frontier(run.plan&.gop_count) - run.start_gop < COLD_GOPS
      end
    end

    # Restarts whose moment has come: each for the last place asked. And
    # runs the publishing thread found fault with: stopped, and why recorded.
    sig { void }
    def drain = @lock.synchronize { drain_held }

    # Called from the publishing thread (RunPublishing).
    sig { void }
    def publish_ready = @publishing.publish_ready

    # Keeps the cache inside its budget, from the sweep's own thread.
    sig { void }
    def sweep = @sweep.call

    # Seconds until the next held restart is due, for the loop's wait.
    sig { returns(T.nilable(Float)) }
    def next_due_in
      due = @lock.synchronize { @pending.values.map(&:due).min }
      due && [ due - monotonic, 0.0 ].max
    end

    # Housekeeping, every few seconds, from a thread of its own
    # (bin/transcoder): reap finished runs, stop idle ones. Each step holds
    # the runs only for itself, and what is only a query — whether a remote
    # run has ended, what the sessions say, ending abandoned channels — is
    # asked without them, so a seek arriving meanwhile is answered between
    # steps rather than after the lot. Clearing the cache is the sweep's.
    sig { void }
    def tick
      @lock.synchronize { reap(local_only: true) }
      reap_remote
      @lock.synchronize { measure_shares }
      seen = sessions_seen
      @lock.synchronize do
        promote_watched(seen)
        throttle(seen)
        sample_speeds(seen)
      end
      @lock.synchronize { watch_output }
      @lock.synchronize { stop_idle(seen) }
      end_abandoned_standby
      @lock.synchronize do
        now = monotonic
        @wanted.reject! { |_, wanted| now - wanted.at > SUPERSEDED_FOR }
        forget_asked
      end
    end

    # A channel tuned ahead is now the one on screen (PlaybackSessionsController
    # #watch): its runs started at a tuned-ahead pace — real time, a short
    # burst — and keep it for as long as they run, so the player sat at
    # their edge for the rest of the programme. Each starts again where it
    # had got to, at the pace of a play; what it made stays published.
    sig { params(session_id: String).void }
    def watching(session_id)
      @lock.synchronize do
        @runs.values.select { |run| run.session_id == session_id && run.pace.standby }.each { |run| repace(run) }
      end
    end

    # This machine converting video for someone watching right now.
    sig { returns(T::Boolean) }
    def busy? = @lock.synchronize { @runs.values.any? { |run| run.video && !run.handle.remote? && run.handle.alive? } }

    # Every run of a session, its smaller versions' too.
    sig { params(session_id: String).void }
    def stop(session_id)
      @lock.synchronize { @runs.select { |_, run| run.session_id == session_id }.each_key { |run_key| stop_run(run_key) } }
    end

    sig { void }
    def stop_all
      @lock.synchronize { @runs.keys.each { |run_key| stop_run(run_key) } }
    end

    # Between ticks, as often as every CHECK_EVERY: the runs here that have
    # exited, and those that have stopped making anything. Both cost a
    # waitpid and a stat per run, so a crash or a hang costs the player a
    # second rather than up to a tick.
    sig { void }
    def check_local
      now = monotonic
      return if @checked_at && now - @checked_at < CHECK_EVERY

      @checked_at = now
      @lock.synchronize do
        reap(local_only: true)
        watch_output(local_only: true)
      end
    end

    private

    sig { params(session_id: String, gop: Integer, variant: Integer, resent: T::Boolean).void }
    def request_held(session_id, gop, variant, resent:)
      run_key = key(session_id, variant)
      now = monotonic
      wanted = @wanted[run_key]
      return if resent && wanted && wanted.gop != gop && now - wanted.at < SUPERSEDED_FOR

      unless resent
        @wanted[run_key] = Wanted.new(gop: gop, at: now)
        @asked = @asked.merge(Cache.directory(session_id, variant).to_s => gop).freeze
      end
      # A run here that has died is settled now — retried, or given up on —
      # rather than waited on until the next tick notices.
      settle_if_exited(run_key)
      prepared = prepare(session_id, variant)
      return if prepared.nil? || !prepared.session.method_enum.streamed?

      session = prepared.session
      plan = prepared.plan
      # Given up on (fail_run): its error stands, and the player falls back
      # a rung (Playback::Fallback) rather than this trying a third time.
      failed = @failed_at[run_key]
      return if failed && now - failed < RETRY_WINDOW && session.transcode_error && !@runs.key?(run_key)

      gop = gop.clamp(0, plan.gop_count - 1)
      run = @runs[run_key]
      # Asked for anything: going again, and paused later if still far ahead.
      resume(run, why: "request") if run&.paused
      if run && run.handle.alive? && run.reaches?(gop, plan)
        # Answered by the run already going: nothing to restart.
        @pending.delete(run_key)
        return
      end

      # Debounced only when there's something to replace: a session's very
      # first start has no run a later request could save restarting.
      if @debounce.positive? && (run || @pending.key?(run_key))
        @pending[run_key] = Pending.new(session_id: session_id, variant: variant, gop: gop, due: now + @debounce)
      elsif !hold_for_share(session, variant, gop)
        start(session, plan, gop, prepared.version)
      end
    end

    sig { void }
    def drain_held
      settle_faults
      now = monotonic
      @pending.values.select { |pending| pending.due <= now }.each do |pending|
        @pending.delete(key(pending.session_id, pending.variant))
        prepared = prepare(pending.session_id, pending.variant)
        next if prepared.nil?
        next if hold_for_share(prepared.session, pending.variant, pending.gop, held_since: pending.held_since)

        start(prepared.session, prepared.plan, pending.gop, prepared.version)
      end
    end

    sig { params(session_id: String, variant: Integer).returns(String) }
    def key(session_id, variant) = variant.zero? ? session_id : "#{session_id}:v#{variant}"

    # What a run of this session (one of its versions) starts from — or
    # nil when there's nothing to start: the session gone or over, or no
    # such version.
    sig { params(session_id: String, variant: Integer).returns(T.nilable(Prepared)) }
    def prepare(session_id, variant)
      session = PlaybackSession.unscoped.find_by(id: session_id)
      return if session.nil? || !session.active?

      version = Variants.find(session, variant)
      return if version.nil?

      Prepared.new(session: session, version: version, plan: SegmentPlan.for(session))
    end

    sig { returns(T::Hash[String, Seen]) }
    def sessions_seen
      ids = @lock.synchronize { @runs.values.map(&:session_id).uniq }
      return {} if ids.empty?

      quiet = Arel.sql(PlaybackSession.sanitize_sql_array([ "state = ? OR (last_seen_at < ? AND NOT standby)",
        PlaybackSession::State::Ended.serialize, IDLE.ago ]))
      PlaybackSession.unscoped.where(id: ids)
        .pluck(:id, quiet, :standby, :position_seconds, :start_position_seconds)
        .to_h do |id, idle, standby, position, start|
          [ id, Seen.new(quiet: idle == true, standby: standby == true, position_seconds: position.to_f, start_position_seconds: start&.to_f) ]
        end
    end

    # A switch to a channel tuned ahead whose signal was missed (the
    # transcoder restarting as it came): caught here, a tick later.
    sig { params(seen: T::Hash[String, Seen]).void }
    def promote_watched(seen)
      @runs.values.select { |run| run.pace.standby && seen[run.session_id]&.standby == false }.each { |run| repace(run) }
    end

    sig { params(run: Run).void }
    def repace(run)
      prepared = prepare(run.session_id, run.variant)
      return if prepared.nil? || prepared.session.standby

      session = prepared.session
      plan = prepared.plan
      frontier = run.advance_frontier(plan.gop_count)
      # Made to the end already: nothing left to read faster.
      return if frontier >= plan.gop_count

      @pending.delete(key(session.id, run.variant))
      start(session, plan, frontier, prepared.version, reason: RunTelemetry::Reason::Watched)
    end

    sig { void }
    def forget_asked
      going = @runs.values.to_set { |run| Cache.directory(run.session_id, run.variant).to_s }
      @asked = @asked.select { |directory, _| going.include?(directory) }.freeze if @asked.size > going.size
    end

    # Stops a run on purpose (a seek, the session over), or for a failure
    # already recorded on its row.
    sig { params(run_key: String).void }
    def stop_run(run_key)
      run = @runs.delete(run_key)
      return if run.nil?

      Runner.kill(run.handle)
      publish_running
      discard(run)
      RunRecord.close(run, log: @log, failure: nil)
    end

    # What a run left unpublished goes with it.
    sig { params(run: Run).void }
    def discard(run)
      FileUtils.rm_rf(run.staging)
    rescue SystemCallError
      nil
    end

    sig { params(run_key: String, run: Run).returns(String) }
    def watch_key(run_key, run) = "#{run_key}@#{run.clock}"

    sig { void }
    def publish_running
      @running_ids = @runs.values.map(&:session_id).to_set.freeze
      @publishing.watch(@runs.filter_map do |run_key, run|
        publisher = run.publisher
        next if publisher.nil?

        RunPublishing::Watch.new(key: watch_key(run_key, run), session_id: run.session_id, variant: run.variant, start_gop: run.start_gop,
          staging: run.staging, publisher: publisher)
      end)
    end

    # A run whose fragments weren't the plan's: stopped, with why on the
    # session (what a waiting request answers with) and in Activity.
    sig { void }
    def settle_faults
      @publishing.each_fault do |fault|
        run_key, run = @runs.find { |name, candidate| watch_key(name, candidate) == fault.key }
        next if run_key.nil? || run.nil?
        next hand_over(run_key, run, fault) if fault.init && took_over?(run)

        refused(run_key, run, "#{fault.message}\n#{RunRecord.log_tail(run)}")
        stop_run(run_key)
        give_up(run.session_id, run.variant, "The stream's fragments weren't what was planned: #{fault.message}")
      end
    end

    # A run here carrying on for a remote transcoder that went away (settle,
    # Runner::Exit#offline) whose init segment isn't the one that
    # transcoder published: another encoder, or the same one set otherwise.
    # Nothing it makes can be played with what the player already has, and
    # a VOD playlist can't be told of a new one partway. Not this file's
    # fault, nor the rung's: the session is let go with why, and the
    # player's fallback (Playback::Fallback) starts the play again where
    # the viewer is, on the same rung, made here from the start.
    sig { params(run_key: String, run: Run, fault: RunPublishing::Fault).void }
    def hand_over(run_key, run, fault)
      RunRecord.close(run, log: @log, failure: TranscodeRun::Failure::Handover, tail: fault.message)
      Glass.increment("transcoder.failures", tags: { failure: TranscodeRun::Failure::Handover.serialize })
      # Not tried again here: another run would make the same init.
      @failed_at[run_key] = monotonic
      stop_run(run_key)
      message = "Its transcoder went away, and this one encodes the picture differently: starting again where the viewer is"
      @log.call("session #{run.session_id}: #{message}")
      RunTelemetry.gave_up(run.session_id, run.variant, message)
      PlaybackSession.unscoped.find_by(id: run.session_id)&.transcode_failed!(message, severity: Activity::Severity::Warn)
    end

    # The session's stream was being made on a remote transcoder that went
    # away (its run Lost), so what's published came from there.
    sig { params(run: Run).returns(T::Boolean) }
    def took_over?(run)
      !run.handle.remote? && run.variant.zero? &&
        TranscodeRun.where(playback_session_id: run.session_id, failure: TranscodeRun::Failure::Lost.serialize)
          .where.not(transcode_node_id: nil).exists?
    end

    # What it made can't be served, and another run of the same file would
    # make the same: no second try, until RETRY_WINDOW says it's a new evening.
    sig { params(run_key: String, run: Run, tail: T.nilable(String)).void }
    def refused(run_key, run, tail)
      RunRecord.close(run, log: @log, failure: TranscodeRun::Failure::Refused, tail: tail)
      Glass.increment("transcoder.failures", tags: { failure: TranscodeRun::Failure::Refused.serialize })
      @failed_at[run_key] = monotonic
    end

    sig { returns(Float) }
    def monotonic = Process.clock_gettime(Process::CLOCK_MONOTONIC).to_f

    sig do
      params(session: PlaybackSession, plan: SegmentPlan, gop: Integer, version: Variants::Variant,
        reason: T.nilable(RunTelemetry::Reason)).void
    end
    def start(session, plan, gop, version, reason: nil)
      launch(session, plan, gop, version, reason: reason)
    rescue StandardError => e
      # Never got going — its arguments, its spawn: the session says so
      # rather than every request waiting out its 20 s.
      Rails.error.report(e, handled: true, source: "transcoder")
      RunRecord.unstartable(session, version.index, gop, @profile.kind, e)
      give_up(session.id, version.index, "ffmpeg couldn't be started: #{e.message}")
    end

    sig do
      params(session: PlaybackSession, plan: SegmentPlan, gop: Integer, version: Variants::Variant,
        reason: T.nilable(RunTelemetry::Reason)).void
    end
    def launch(session, plan, gop, version, reason: nil)
      variant = version.index
      before = @runs[key(session.id, variant)]
      reason ||= launch_reason(before)
      stop_run(key(session.id, variant))
      directory = Cache.directory(session.id, variant)
      FileUtils.mkdir_p(directory)
      # Smaller versions are converted here, never on a remote transcoder.
      node = variant.zero? ? session.transcode_node : nil
      smaller = version.original? ? nil : version
      if node && !node.online?
        # Its transcoder went away: carry on here.
        session.update_columns(transcode_node_id: nil) # rubocop:disable Rails/SkipsModelValidations
        node = nil
      end
      # A run here writes into a directory of its own, and what it finishes
      # is published from there (Publisher); a remote one's worker uploads.
      staging = T.let(nil, T.nilable(Pathname))
      record = T.let(nil, T.nilable(TranscodeRun))
      log_from = T.let(0, Integer)
      encoder = node&.profile&.kind&.serialize
      pace = Pace.for(session, converting: !smaller.nil? || !session.video_copy?)
      handle =
        if node
          Runner.start_remote(node, session: session, attributes: { encoder: node.profile.kind.serialize, start_gop: gop, variant: variant }) do |source|
            FfmpegArgs.build(session, plan, start_gop: gop, directory: Pathname.new(Runner::OUT), profile: node.profile, input: source, pace: pace)
          end
        else
          @sweep.ensure_room!
          staging = Cache.staging(session.id, SecureRandom.hex(4), variant)
          FileUtils.mkdir_p(staging)
          profile = profile_for(session)
          encoder = profile.kind.serialize
          argv = FfmpegArgs.build(session, plan, start_gop: gop, directory: staging, profile: profile, variant: smaller, pace: pace)
          log = directory.join("ffmpeg.log")
          log_from = log.file? ? log.size : 0
          spawned = Runner.spawn_local(argv, log: log)
          record = TranscodeRun.create!(playback_session_id: session.id, state: TranscodeRun::State::Running.serialize,
            argv: argv, encoder: profile.kind.serialize, start_gop: gop, variant: variant, started_at: Time.current)
          spawned
        end
      # Its uploads are published as they arrive (NodeLink), from here.
      staging ||= Cache.staging(session.id, handle.run_id, variant)
      publisher = handle.remote? ? nil : Publisher.new(session_id: session.id, variant: variant, plan: plan)
      run = @runs[key(session.id, variant)] = Run.new(session_id: session.id, variant: variant, handle: handle, start_gop: gop,
        video: !smaller.nil? || session.method_enum == PlaybackSession::Method::VideoTranscode,
        frontier: gop, clock: monotonic, staging: staging, publisher: publisher,
        record_id: record&.id || handle.run_id, log_from: log_from, progressed_at: monotonic, plan: plan, pace: pace)
      publish_running
      RunTelemetry.launched(session, run, reason: reason, encoder: encoder.to_s,
        placement: node ? "remote" : "local", node: node&.name)
      if variant.zero?
        session.update_columns(run_start: gop, transcode_error: nil) # rubocop:disable Rails/SkipsModelValidations
      end
      where = node ? "on #{node.name}" : "ffmpeg #{handle.pid}"
      version_label = smaller ? " at #{smaller.height}p" : ""
      paced = pace.throttled && (pace.standby || pace.slow?) ? ", reading #{pace.burst.round}s then #{pace.rate}x#{pace.standby ? ' (tuned ahead)' : ' (slow share)'}" : ""
      @log.call("session #{session.id}#{version_label}: #{where} from GOP #{gop} (#{plan.gop_start_ms(gop) / 1000.0}s)#{paced}")
    end

    # Why a run is starting, from the one it replaces.
    sig { params(before: T.nilable(Run)).returns(RunTelemetry::Reason) }
    def launch_reason(before)
      return RunTelemetry::Reason::Start if before.nil?

      before.handle.alive? ? RunTelemetry::Reason::Seek : RunTelemetry::Reason::Restart
    end

    # This machine's encoder, or its CPU for a session that fell back from a
    # hardware encoder that failed it (Playback::Fallback).
    sig { params(session: PlaybackSession).returns(Encoders::Profile) }
    def profile_for(session)
      return @profile unless session.constraints.software && @profile.kind.hardware?

      Encoders::Profile.new(kind: Encoders::Kind::Software, tonemap_filter: @profile.tonemap_filter)
    end

    # A run that exited: fine if it reached the end, a recorded error if not.
    # local_only: just the runs here, whose exit costs a waitpid to learn;
    # a remote run's is a query.
    sig { params(local_only: T::Boolean).void }
    def reap(local_only: false)
      @runs.dup.each do |run_key, run|
        next if local_only && run.handle.remote?

        exit = Runner.poll(run.handle)
        next if exit.nil?

        settle(run_key, run, exit)
      end
    end

    # A remote run's end is a query: asked holding nothing, and settled
    # holding the runs — if it's still the run that was asked about.
    sig { void }
    def reap_remote
      remote = @lock.synchronize { @runs.select { |_, run| run.handle.remote? } }
      ended = T.let({}, T::Hash[String, [ Run, Runner::Exit ]])
      remote.each do |run_key, run|
        exit = Runner.poll(run.handle)
        ended[run_key] = [ run, exit ] if exit
      end
      return if ended.empty?

      @lock.synchronize do
        ended.each { |run_key, (run, exit)| settle(run_key, run, exit) if @runs[run_key].equal?(run) }
      end
    end

    sig { params(run_key: String).void }
    def settle_if_exited(run_key)
      run = @runs[run_key]
      return if run.nil? || run.handle.remote?

      exit = Runner.poll(run.handle)
      settle(run_key, run, exit) if exit
    end

    sig { params(run_key: String, run: Run, exit: Runner::Exit).void }
    def settle(run_key, run, exit)
      session_id = run.session_id
      # The last of what it wrote, before it's forgotten.
      @publishing.finish(watch_key(run_key, run))
      @runs.delete(run_key)
      publish_running
      discard(run)
      tail = exit.message || RunRecord.log_tail(run)
      if exit.offline
        RunRecord.close(run, log: @log, failure: TranscodeRun::Failure::Lost, tail: tail)
        # The next request for a GOP starts it again here.
        PlaybackSession.unscoped.where(id: session_id).update_all(transcode_node_id: nil) # rubocop:disable Rails/SkipsModelValidations
        @log.call("session #{session_id}: #{exit.message}; carrying on here")
        return
      end
      # Its session already says why (NodeLink).
      return refused(run_key, run, tail) if exit.failure == TranscodeRun::Failure::Refused

      if exit.success?
        # Done before it could be measured: it read at the share's speed
        # all the way, if its whole film was inside the burst.
        ShareMeasure.call(run, finished: true) unless run.measured
        RunRecord.close(run, log: @log, failure: nil, status: 0, tail: tail)
      elsif exit.signal
        # Nothing here sends a signal to a run it still lists: it crashed.
        fail_run(run_key, run, TranscodeRun::Failure::Crashed, "ffmpeg was killed by SIG#{::Signal.signame(T.must(exit.signal))}",
          signal: exit.signal, tail: tail)
      elsif exit.status
        fail_run(run_key, run, TranscodeRun::Failure::Exited, "ffmpeg exited #{exit.status}", status: exit.status, tail: tail)
      elsif exit.failure
        fail_run(run_key, run, T.must(exit.failure), remote_failure(T.must(exit.failure), exit.message), tail: tail)
      else
        RunRecord.close(run, log: @log, failure: nil, tail: tail)
      end
    end

    # Why a remote run stopped, when it couldn't report a code.
    sig { params(failure: TranscodeRun::Failure, message: T.nilable(String)).returns(String) }
    def remote_failure(failure, message)
      failure == TranscodeRun::Failure::Lost && message ? message : "ffmpeg was killed on its transcoder"
    end

    # Pauses a run far ahead of its player, and lets it go again when the
    # player nears it: a paused or abandoned play no longer converts the
    # rest of the film, nor fills the cache with it.
    sig { params(seen: T::Hash[String, Seen]).void }
    def throttle(seen)
      @runs.each do |run_key, run|
        plan = run.plan
        next if run.handle.remote? || plan.nil?

        player = player_gop(run_key, plan, seen[run.session_id])
        next if player.nil?

        run.advance_frontier(plan.gop_count)
        last = plan.gop_count - 1
        ahead = plan.gop_start_ms([ run.frontier, last ].min) - plan.gop_start_ms([ player, last ].min)
        if !run.paused && ahead > AHEAD_PAUSE_MS
          run.handle.pause
          run.paused = true
          run.paused_at = monotonic
          RunTelemetry.paused(run, ahead_ms: ahead)
        elsif run.paused && ahead < AHEAD_RESUME_MS
          resume(run, why: "near")
        end
      end
    end

    # Where a run's player is: the furthest of where it last had to ask and
    # where it last said it was playing. Asking alone moved only on a miss —
    # a player filling its buffer from what was made asks for nothing — so a
    # run paused far ahead stayed paused until the player ran into its edge
    # and waited there. A session's position is 0 until its first report,
    # so a resume counts from where it began.
    sig { params(run_key: String, plan: SegmentPlan, seen: T.nilable(Seen)).returns(T.nilable(Integer)) }
    def player_gop(run_key, plan, seen)
      position = seen && [ seen.position_seconds, seen.start_position_seconds ].compact.max
      [ @wanted[run_key]&.gop, position && plan.gop_at((position * 1000).round) ].compact.max
    end

    # Each run here, once, while it is still inside its burst: how fast its
    # share delivered the film it has made (ShareSpeed). A run past its
    # burst by then read at least that fast, which counts only when it's
    # enough to call the share fast.
    sig { void }
    def measure_shares
      @runs.each_value { |run| ShareMeasure.call(run) unless run.measured || run.paused }
    end

    # How fast each run is making film (RunTelemetry), every tick; a
    # conversion that stays too slow for its player is let off a step
    # (EncodeSpeed).
    sig { params(seen: T::Hash[String, Seen]).void }
    def sample_speeds(seen)
      now = monotonic
      @runs.each_value do |run|
        speed = RunTelemetry.sample_speed(run, now: now)
        next if speed.nil?

        run.slow_samples = speed < EncodeSpeed::KEEPS_UP ? run.slow_samples + 1 : 0
      end
      @runs.select { |_, run| run.slow_samples >= EncodeSpeed::SLOW_SAMPLES }.each { |run_key, run| keep_up(run_key, run, seen) }
    end

    # A conversion making film slower than its player needs it. Not one
    # held back on purpose — tuned ahead, reading a slow share (which a
    # faster encoder wouldn't help), a smaller version (the player moves off
    # it by itself) — nor one far enough ahead to outlast it.
    sig { params(run_key: String, run: Run, seen: T::Hash[String, Seen]).void }
    def keep_up(run_key, run, seen)
      run.slow_samples = 0
      plan = run.plan
      pace = run.pace
      return if plan.nil? || !run.video || !run.variant.zero? || run.paused || run.slow_noted
      return if pace.standby || pace.slow? || (pace.throttled && pace.rate < EncodeSpeed::KEEPS_UP)

      player = player_gop(run_key, plan, seen[run.session_id])
      return if player && lead_ms(run, plan, player) > EncodeSpeed::LEAD_MS

      session = PlaybackSession.unscoped.find_by(id: run.session_id)
      return if session.nil? || !session.active?

      height = session.stored_decision.video&.fetch("height", nil)
      height = height.is_a?(Integer) ? height : nil
      software = !run.handle.remote? && profile_for(session).kind == Encoders::Kind::Software
      case EncodeSpeed.next_step(session.constraints, height: height, software: software)
      when EncodeSpeed::Step::Faster then go_faster(run_key, run, session, plan)
      when EncodeSpeed::Step::Smaller then go_smaller(run_key, run, session, T.must(height))
      when nil then too_slow_anyway(run, session, height)
      end
    end

    # Film a run has made ahead of where its player is.
    sig { params(run: Run, plan: SegmentPlan, player: Integer).returns(Integer) }
    def lead_ms(run, plan, player)
      last = plan.gop_count - 1
      plan.gop_start_ms([ run.advance_frontier(plan.gop_count), last ].min) - plan.gop_start_ms([ player, last ].min)
    end

    # On with a faster preset from where it has got to, kept on the
    # session: its init segment is the same (EncoderArgs::FASTER_PRESET),
    # so what's published plays straight on into what it makes now.
    sig { params(run_key: String, run: Run, session: PlaybackSession, plan: SegmentPlan).void }
    def go_faster(run_key, run, session, plan)
      frontier = run.advance_frontier(plan.gop_count)
      return if frontier >= plan.gop_count

      version = Variants.find(session, run.variant)
      return if version.nil?

      faster = session.constraints.with(faster: true)
      session.update_columns(decision: session.decision.merge("constraints" => faster.to_h)) # rubocop:disable Rails/SkipsModelValidations
      @pending.delete(run_key)
      message = "This machine wasn't converting it as fast as it plays: on from #{clock(plan, frontier)} with a faster preset"
      @log.call("session #{session.id}: #{message}")
      attention(session, message)
      start(session, SegmentPlan.for(session), frontier, version, reason: RunTelemetry::Reason::Faster)
    end

    # Still too slow at its fastest: the session is let go with why, and
    # the player's fallback starts it again where the viewer is, a rung
    # smaller (Fallback). A smaller picture is a different stream, which a
    # playlist the player already has can't be told of partway.
    sig { params(run_key: String, run: Run, session: PlaybackSession, height: Integer).void }
    def go_smaller(run_key, run, session, height)
      smaller = T.must(EncodeSpeed.smaller_height(height))
      message = "This machine couldn't convert it at #{height}p as fast as it plays: starting again at #{smaller}p where the viewer is"
      RunRecord.close(run, log: @log, failure: TranscodeRun::Failure::TooSlow, tail: message)
      Glass.increment("transcoder.failures", tags: { failure: TranscodeRun::Failure::TooSlow.serialize })
      # Not tried again here: the same run would be just as slow.
      @failed_at[run_key] = monotonic
      stop_run(run_key)
      @log.call("session #{session.id}: #{message}")
      RunTelemetry.gave_up(session.id, run.variant, message)
      session.transcode_failed!(message, severity: Activity::Severity::Warn)
    end

    # Too slow with nothing left to give up: the player will wait, and
    # Needs attention says why — once a run.
    sig { params(run: Run, session: PlaybackSession, height: T.nilable(Integer)).void }
    def too_slow_anyway(run, session, height)
      run.slow_noted = true
      at = height ? " at #{height}p" : ""
      message = "This machine can't convert it#{at} as fast as it plays, even at its fastest: it will pause to catch up"
      @log.call("session #{session.id}: #{message}")
      attention(session, message)
    end

    sig { params(session: PlaybackSession, message: String).void }
    def attention(session, message)
      Activity.record(source: "playback", event: "transcode.slow", severity: Activity::Severity::Warn, subject: session,
        household_id: session.household_id, summary: message)
    end

    sig { params(plan: SegmentPlan, gop: Integer).returns(String) }
    def clock(plan, gop)
      seconds = plan.gop_start_ms(gop) / 1000
      format("%<m>d:%<s>02d", m: seconds / 60, s: seconds % 60)
    end

    sig { params(run: Run, why: String).void }
    def resume(run, why:)
      run.handle.resume
      run.paused = false
      now = monotonic
      paused_for = now - (run.paused_at || now)
      RunTelemetry.resumed(run, why: why, paused_for: paused_for)
      run.paused_for += paused_for
      run.paused_at = nil
      # Its silence while paused wasn't a stall, nor a speed.
      run.progressed_at = now
      run.speed_mark = nil
    end

    # The watchdog: a run asked for a GOP it hasn't made, that has made
    # nothing at all for too long, is stuck — however near the estimate
    # (Run#reaches?) says the GOP is. Every resend would otherwise be
    # answered by waiting on it, and the player by 503s until it gave up.
    # local_only: just the runs here, between ticks (check_local); a remote
    # run's progress is a query.
    sig { params(local_only: T::Boolean).void }
    def watch_output(local_only: false)
      now = monotonic
      @runs.dup.each do |run_key, run|
        next if run.paused || (local_only && run.handle.remote?)

        mark = output_mark(run)
        if mark != run.output_mark
          run.output_mark = mark
          run.progressed_at = now
          next
        end
        wanted = @wanted[run_key]
        next if wanted.nil? || wanted.gop < run.start_gop || Cache.gop_ready?(run.session_id, wanted.gop, run.variant)

        limit = run.frontier > run.start_gop || staged_anything?(run) ? STALL_AFTER : FIRST_OUTPUT_WITHIN
        next if now - run.progressed_at < limit

        fail_run(run_key, run, TranscodeRun::Failure::Stalled, "ffmpeg made nothing for #{limit.to_i} s", tail: RunRecord.log_tail(run))
      end
    end

    # What changes whenever a run makes something: its staging directory
    # (a fragment renamed in, or published out), how far its GOPs reach,
    # and for a remote run what its worker last reported.
    sig { params(run: Run).returns(String) }
    def output_mark(run)
      staged = run.staging.directory? ? run.staging.mtime.to_f : nil
      run.advance_frontier(run.plan&.gop_count)
      [ staged, run.frontier, run.handle.progress_seconds ].join(":")
    end

    sig { params(run: Run).returns(T::Boolean) }
    def staged_anything?(run)
      run.staging.directory? && run.staging.children.any? { |path| path.basename.to_s.match?(/\A(gop|open|done|skip)-/) }
    rescue SystemCallError
      false
    end

    # A run that failed: recorded, then started again where it was wanted —
    # once. A second failure this soon is the session's, and the player is
    # told (Segments).
    sig do
      params(run_key: String, run: Run, failure: TranscodeRun::Failure, detail: String,
        status: T.nilable(Integer), signal: T.nilable(Integer), tail: T.nilable(String)).void
    end
    def fail_run(run_key, run, failure, detail, status: nil, signal: nil, tail: nil)
      RunRecord.close(run, log: @log, failure: failure, status: status, signal: signal, tail: tail)
      Glass.increment("transcoder.failures", tags: { failure: failure.serialize })
      now = monotonic
      last = @failed_at[run_key]
      @failed_at[run_key] = now
      gop = [ @wanted[run_key]&.gop, run.frontier ].compact.max || run.frontier
      prepared = (last.nil? || now - last > RETRY_WINDOW) ? prepare(run.session_id, run.variant) : nil
      if prepared
        @log.call("session #{run.session_id}: #{detail}; starting again at GOP #{gop}")
        start(prepared.session, prepared.plan, gop, prepared.version, reason: RunTelemetry::Reason::Retry)
      else
        stop_run(run_key)
        last_line = tail.to_s.strip.lines.last.to_s.strip
        give_up(run.session_id, run.variant, [ detail, last_line.presence ].compact.uniq.join(": "))
      end
    end

    # What the session's waiting requests answer with, and Activity.
    sig { params(session_id: String, variant: Integer, message: String).void }
    def give_up(session_id, variant, message)
      @log.call("session #{session_id}: #{message}")
      RunTelemetry.gave_up(session_id, variant, message)
      # A smaller version failing leaves the original playing; the player
      # moves to another version when its own requests time out.
      return unless variant.zero?

      PlaybackSession.unscoped.find_by(id: session_id)&.transcode_failed!(message)
    end

    # A Grid channel tuned ahead on a page nobody has had open for a
    # while (PlaybackSession::IDLE_AFTER): ended, so its token stops working
    # and it's off every list of what's playing. A play of its own is left
    # alone however long it's paused — resuming it must still work.
    sig { void }
    def end_abandoned_standby
      PlaybackSession.unscoped.where(state: PlaybackSession::State::Active.serialize, standby: true)
        .where(last_seen_at: ...PlaybackSession::IDLE_AFTER.ago).find_each(&:end!)
    end

    # A channel tuned ahead fetches nothing once prerolled: its run is kept
    # (paused by the throttle once far enough ahead) until its session ends,
    # untouched for half an hour (end_abandoned_standby). Stopping it after
    # IDLE made switching to it a cold start (docs/APPLETV_STALLS.md › R3).
    sig { params(seen: T::Hash[String, Seen]).void }
    def stop_idle(seen)
      return if @runs.empty?

      ids = @runs.values.map(&:session_id).uniq
      quiet = ids.select { |id| seen[id]&.quiet != false }
      quiet.each do |session_id|
        @log.call("session #{session_id}: stopping idle run")
        stop(session_id)
      end
    end
  end
end

# typed: strict
# frozen_string_literal: true

module Playback
  # Stream's side of think's video work (think:docs/transcoding.md): think
  # offers each pool of the household's machines as one remote transcoder,
  # and runs Stream's conversions on whichever machine has room. Where a
  # worker polls Stream (NodeLink.poll), Stream polls think: the transcoder
  # process asks a few times a second while it has runs there, saying which
  # to start and stop, and hears the pools there are, their room, and what
  # became of its runs.
  module ThinkLink
    extend T::Sig

    # How long between polls: with runs there, and with none (when the poll
    # only keeps the pools' room fresh). Starting or stopping a run doesn't
    # wait for it (nudge).
    BUSY_EVERY = 0.25
    IDLE_EVERY = 1.0

    LOCK = T.let(Mutex.new, Thread::Mutex)
    WAKE = T.let(ConditionVariable.new, Thread::ConditionVariable)
    @nudged = T.let(false, T::Boolean)

    sig { returns(T::Boolean) }
    def self.configured? = Think::Client.configured?

    # A run was made or stopped: the next poll goes now.
    sig { void }
    def self.nudge
      LOCK.synchronize do
        @nudged = true
        WAKE.signal
      end
    end

    # Waits out the time to the next poll, or until a nudge.
    sig { params(seconds: Float).void }
    def self.wait(seconds)
      LOCK.synchronize do
        WAKE.wait(LOCK, seconds) unless @nudged
        @nudged = false
      end
    end

    # One poll of think, and how long to wait before the next.
    sig { params(client: Think::Client).returns(Float) }
    def self.tick(client = Think::Client.new)
      nodes = TranscodeNode.pooled.index_by(&:id)
      runs = TranscodeRun.remote.live.where(transcode_node_id: nodes.keys).order(:created_at).to_a
      by_state = runs.group_by(&:state_enum)
      pending = by_state.fetch(TranscodeRun::State::Pending, []).select { |run| nodes.fetch(T.must(run.transcode_node_id)).enabled }
      running = by_state.fetch(TranscodeRun::State::Running, [])
      stopping = by_state.fetch(TranscodeRun::State::Stopping, [])

      answer = client.transcode(
        start: pending.map { |run| think_run(run, nodes.fetch(T.must(run.transcode_node_id))) },
        stop: stopping.map(&:id), live: (pending + running).map(&:id)
      )
      meet_pools(answer["pools"])
      settle(answer, pending: pending, running: running, stopping: stopping)
      runs.empty? ? IDLE_EVERY : BUSY_EVERY
    end

    # A run as think is handed it: which pool, its class, what it uploads
    # and where. think's machines hold no token of Stream's, so each address
    # is signed for the run.
    sig { params(run: TranscodeRun, node: TranscodeNode).returns(T::Hash[Symbol, T.untyped]) }
    def self.think_run(run, node)
      token = RunToken.issue(run)
      optimize = !run.optimized_version_id.nil?
      {
        id: run.id, pool: node.pool, class: optimize ? "batch" : "interactive", argv: run.argv,
        outputs: optimize ? { final: [ "output.mp4" ] } : { init: [ "init.mp4" ], stream: "gop-*.m4s" },
        upload: "#{Runner::SERVER}/think/transcode/runs/#{token}/files/{name}"
      }
    end
    private_class_method :think_run

    # Each pool think has is one transcoder here, online while think lists
    # it, with the room think says it has for Stream. One it stops listing
    # goes quiet, and its sessions carry on here.
    sig { params(pools: T.untyped).void }
    def self.meet_pools(pools)
      Array(pools).grep(Hash).each do |pool|
        name = pool["pool"].to_s
        next if name.blank? || name.length > 80

        node = TranscodeNode.for_pool(name, name: pool["name"].to_s.presence || "think · #{name}")
        hello = pool["hello"]
        NodeLink.introduce(node, hello) if hello.is_a?(Hash)
        capacity = pool["capacity"].is_a?(Hash) ? pool["capacity"] : {}
        free = pool["free"].is_a?(Hash) ? pool["free"] : {}
        node.max_sessions = capacity["interactive"].to_i.clamp(0, TranscodeNode::POOL_MAX_SESSIONS)
        node.capabilities = node.capabilities.merge("free" => { "interactive" => free["interactive"].to_i, "batch" => free["batch"].to_i },
          "capacity" => { "interactive" => capacity["interactive"].to_i, "batch" => capacity["batch"].to_i })
        seen = node.last_seen_at
        node.last_seen_at = Time.current if seen.nil? || seen < NodeLink::SEEN_EVERY.ago
        node.save! if node.changed?
      end
    end
    private_class_method :meet_pools

    # What think says became of the runs: the ones it took are running, the
    # ones that ended are over, and one it no longer holds that nobody
    # stopped is lost.
    sig do
      params(answer: T::Hash[String, T.untyped], pending: T::Array[TranscodeRun], running: T::Array[TranscodeRun],
        stopping: T::Array[TranscodeRun]).void
    end
    def self.settle(answer, pending:, running:, stopping:)
      report = NodeLink.parse(answer)
      live = (pending + running + stopping).index_by(&:id)
      ended = report.exited.filter_map do |entry|
        run = live[entry.id]
        next if run.nil?

        run.exited!(entry.status, entry.log)
        NodeLink.finish_fragments(run) if entry.status&.zero?
        run.id
      end.to_set
      NodeLink.record_progress(TranscodeRun.remote, report.progress)
      held = report.running.to_set

      pending.each do |run|
        next if ended.include?(run.id) || !held.include?(run.id)

        run.update!(state: TranscodeRun::State::Running.serialize, started_at: Time.current)
      end
      running.each do |run|
        next if ended.include?(run.id) || held.include?(run.id) || !run.started_at&.<(NodeLink::GRACE.ago)

        run.exited!(nil, "think lost track of this run", failure: TranscodeRun::Failure::Lost)
      end
      stopping.each do |run|
        run.exited!(nil, nil) unless ended.include?(run.id) || held.include?(run.id)
      end
    end
    private_class_method :settle
  end
end

# typed: strict
# frozen_string_literal: true

module Playback
  # How many of this process's Puma threads are waiting on the transcoder
  # right now (a segment, an init segment, a live playlist). Waiting is
  # usually right — the transcoder announces a GOP the moment it lands
  # (Readiness), sooner than any retry — but a thread held for up to
  # Segments::WAIT is one the API can't use: a Grid deck with several
  # channels at a slow run's edge could take them all, and every page load
  # queue behind it.
  #
  # So past half the pool, a wait is short: CROWDED_WAIT, then 503 with
  # Retry-After (the players ask again — hls.js's fragment retry, AVPlayer's
  # own), and the threads left over stay free for everything else.
  module Waiters
    extend T::Sig

    # Puma's threads per process (config/puma.rb).
    THREADS = T.let(Integer(ENV.fetch("RAILS_MAX_THREADS", 8)), Integer)
    # Waits past this many at once are crowded.
    LIMIT = T.let([ THREADS / 2, 1 ].max, Integer)
    # How long a crowded wait holds its thread: a GOP that's nearly made
    # is still answered, and nothing holds a thread for long.
    CROWDED_WAIT = 2.0
    RETRY_AFTER = 1

    LOCK = Mutex.new
    COUNT = T.let([ 0 ], T::Array[Integer])

    # Runs the wait with how long it may take: `seconds`, or CROWDED_WAIT
    # when too many threads are waiting already; and whether it was crowded.
    sig do
      type_parameters(:R)
        .params(seconds: Float, block: T.proc.params(allowed: Float, crowded: T::Boolean).returns(T.type_parameter(:R)))
        .returns(T.type_parameter(:R))
    end
    def self.hold(seconds, &block)
      crowded = LOCK.synchronize do
        COUNT[0] = COUNT.fetch(0) + 1
        COUNT.fetch(0) > LIMIT
      end
      begin
        Glass.increment("web.waits.crowded") if crowded
        block.call(crowded ? [ seconds, CROWDED_WAIT ].min : seconds, crowded)
      ensure
        LOCK.synchronize { COUNT[0] = COUNT.fetch(0) - 1 }
      end
    end

    # Waiting now, in this process.
    sig { returns(Integer) }
    def self.count = LOCK.synchronize { COUNT.fetch(0) }
  end
end

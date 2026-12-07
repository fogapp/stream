# typed: strict
# frozen_string_literal: true

module Playback
  # A conversion this machine can't make as fast as it plays (PROPOSAL §0.1,
  # "zero buffering"): a CPU converting 4K HDR, tone-mapping as it goes, can
  # fall under real time, and then the player waits at the run's edge for
  # every segment. The supervisor measures each run's speed (RunTelemetry);
  # a run that stays under KEEPS_UP while its player is close behind is let
  # off a step, and each step is kept on the session's constraints, so it
  # never climbs back into falling behind:
  #
  #   1. a faster x264 preset (software only), changed in place: its init
  #      segment is the same, so the player never knows;
  #   2. one rung smaller, as a new session where the viewer is (Fallback) —
  #      a smaller picture is a different stream, which a playlist already
  #      loaded can't be told of.
  #
  # Below FLOOR it stops stepping, and says so in Needs attention.
  module EncodeSpeed
    extend T::Sig

    # Times real time a run has to make film at to keep ahead: real time
    # itself leaves the player at its edge, waiting out every hiccup.
    KEEPS_UP = 1.2

    # Speed samples in a row (each RunTelemetry::SAMPLE_AT_LEAST, a tick
    # apart) under KEEPS_UP before a step: one slow sample is a busy moment.
    SLOW_SAMPLES = 2

    # Film a run may be ahead of its player and still be let be, however
    # slow: a minute of buffer outlasts a slow patch, and a step costs
    # picture.
    LEAD_MS = 60_000

    # The heights a conversion steps down through, and the smallest it is
    # made: under that, a picture costs more than a wait does.
    LADDER = T.let([ 1440, 1080, 720, 480 ].freeze, T::Array[Integer])
    FLOOR = 480

    class Step < T::Enum
      enums do
        # A faster x264 preset, in place.
        Faster = new
        # One rung smaller, as a new session.
        Smaller = new
      end
    end

    # The next step for a conversion this tall, under these constraints, on
    # this kind of encoder. nil: nothing left to give up.
    sig { params(constraints: Constraints, height: T.nilable(Integer), software: T::Boolean).returns(T.nilable(Step)) }
    def self.next_step(constraints, height:, software:)
      return Step::Faster if software && !constraints.faster
      return Step::Smaller if height && smaller_height(height)

      nil
    end

    # The rung below a height, nil at the floor. A height just over a rung
    # (a 1088-line encode) counts as that rung.
    sig { params(height: Integer).returns(T.nilable(Integer)) }
    def self.smaller_height(height)
      LADDER.find { |rung| rung < height - 60 && rung >= FLOOR }
    end
  end
end

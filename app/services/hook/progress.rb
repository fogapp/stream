# typed: strict
# frozen_string_literal: true

module Hook
  # How far along something asked of Hook is (PROPOSAL §7.9): which phase it
  # is in, how much of it has arrived, and roughly how long is left. The
  # time left is the download client's own, as Hook last read it (`eta_at`,
  # the jobs ahead in its queue included). When the client gives none — a
  # watch folder, no speed yet — the estimate is Stream's: the pace so far,
  # carried forward. A film is one piece; a show's request is its episodes.
  module Progress
    extend T::Sig

    class Phase < T::Enum
      include ApplicationEnum

      enums do
        # Hook is searching, or waiting to search again.
        Looking = new("looking")
        Unreleased = new("unreleased")
        Downloading = new("downloading")
        # Downloaded; Hook is checking and filing it, and Stream hasn't scanned it yet.
        Finishing = new("finishing")
        # Nothing moves until a person looks at it in Hook.
        Stalled = new("stalled")
        # In Stream, playable.
        Available = new("available")
      end
    end

    # One film or episode: Hook's want status and its download, if one is
    # running, and whether Stream already plays it.
    class Piece < T::Struct
      const :status, T.nilable(String)
      const :percent, T.nilable(Float)
      const :started_at, T.nilable(ActiveSupport::TimeWithZone)
      # When the download client expects it done, by Hook's last look.
      const :eta_at, T.nilable(ActiveSupport::TimeWithZone), default: nil
      const :held, T::Boolean
    end

    class Reading < T::Struct
      const :phase, Phase
      # 0 to 1, when there is something to measure.
      const :fraction, T.nilable(Float), default: nil
      const :eta_seconds, T.nilable(Integer), default: nil
      # Pieces counted, and how many of them Stream plays.
      const :total, Integer, default: 1
      const :held, Integer, default: 0
    end

    sig { params(piece: Piece, now: ActiveSupport::TimeWithZone).returns(Reading) }
    def self.film(piece, now: Time.current)
      return Reading.new(phase: Phase::Available, fraction: 1.0, held: 1) if piece.held

      phase = phase_of(piece.status)
      case phase
      when Phase::Downloading
        Reading.new(phase: phase, fraction: (piece.percent.to_f / 100).clamp(0.0, 1.0), eta_seconds: eta_seconds(piece, now))
      when Phase::Finishing then Reading.new(phase: phase, fraction: 1.0)
      when Phase::Looking, Phase::Unreleased, Phase::Stalled, Phase::Available then Reading.new(phase: phase)
      else T.absurd(phase)
      end
    end

    # Every episode asked for, as one reading. Episodes not out yet aren't
    # counted: they arrive when they air, not when this request is done.
    # Time left is known only when everything still to come has an
    # estimate: the latest of them, which for a queue is the last in line.
    sig { params(pieces: T::Array[Piece], now: ActiveSupport::TimeWithZone).returns(Reading) }
    def self.show(pieces, now: Time.current)
      readings = pieces.map { |piece| film(piece, now: now) }.reject { |reading| reading.phase == Phase::Unreleased }
      return Reading.new(phase: Phase::Unreleased, total: 0) if readings.empty?

      held = readings.count { |reading| reading.phase == Phase::Available }
      return Reading.new(phase: Phase::Available, fraction: 1.0, total: readings.length, held: held) if held == readings.length

      phases = readings.map(&:phase)
      phase = [ Phase::Downloading, Phase::Finishing, Phase::Looking ].find { |each| phases.include?(each) } || Phase::Stalled
      coming = readings.reject { |reading| [ Phase::Available, Phase::Finishing ].include?(reading.phase) }.map(&:eta_seconds)
      Reading.new(phase: phase, fraction: readings.sum(0.0) { |reading| reading.fraction.to_f } / readings.length,
        eta_seconds: coming.empty? || coming.any?(&:nil?) ? nil : coming.compact.max, total: readings.length, held: held)
    end

    # Hook's want statuses (hook:app/models/want.rb), as the person waiting
    # cares about them. One Stream doesn't know yet reads as still looking.
    sig { params(status: T.nilable(String)).returns(Phase) }
    def self.phase_of(status)
      case status
      when "downloading" then Phase::Downloading
      when "importing", "delivering", "fulfilled", "cutoff_unmet" then Phase::Finishing
      when "unreleased" then Phase::Unreleased
      when "needs_review", "unavailable", "paused" then Phase::Stalled
      else Phase::Looking
      end
    end
    private_class_method :phase_of

    # The client's estimate when Hook has one; one that has just passed
    # reads as any moment now. Otherwise the pace so far — and under one
    # percent that is noise, saying hours for a download only just begun.
    sig { params(piece: Piece, now: ActiveSupport::TimeWithZone).returns(T.nilable(Integer)) }
    def self.eta_seconds(piece, now)
      expected = piece.eta_at
      return [ (expected - now).round, 0 ].max if expected

      percent = piece.percent
      started = piece.started_at
      return nil if percent.nil? || started.nil? || percent < 1 || percent >= 100

      elapsed = now - started
      elapsed.positive? ? (elapsed * (100 - percent) / percent).round : nil
    end
    private_class_method :eta_seconds
  end
end

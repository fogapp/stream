# typed: strict
# frozen_string_literal: true

module Sports
  # What MLB's and the NBA's schedules share (PROPOSAL §7.8): the day the
  # league calls today, here, and a day's answer kept briefly while a game is
  # on and longer when none is.
  module LiveCache
    extend T::Sig

    # A day with a game on is asked again every few seconds at most; any
    # other, every few minutes.
    LIVE_KEEP = T.let(15.seconds, ActiveSupport::Duration)
    KEEP = T.let(5.minutes, ActiveSupport::Duration)

    # The day a league calls today, where this server is.
    sig { returns(Date) }
    def self.today = Time.current.in_time_zone(AppSetting.cached.zone).to_date

    # The kept answer under `key` when it's still the right shape, else
    # `fetch`'s, kept for as long as `live` says it may be.
    sig do
      params(key: String, shape: T.any(T.class_of(Array), T.class_of(Hash)), live: T.proc.params(value: T.untyped).returns(T::Boolean),
        fetch: T.proc.returns(T.untyped)).returns(T.untyped)
    end
    def self.fetch(key, shape:, live:, &fetch)
      cached = Rails.cache.read(key)
      return cached if cached.is_a?(shape)

      value = fetch.call
      Rails.cache.write(key, value, expires_in: live.call(value) ? LIVE_KEEP : KEEP)
      value
    end
  end
end

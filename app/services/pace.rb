# typed: strict
# frozen_string_literal: true

# How fast Stream asks an outside site for things (PROPOSAL §5.6). Every
# process spends from the one allowance, kept in Postgres, which refills by
# the minute: a scan, a poll and a download at once are still one address
# to YouTube. Work nobody is waiting on (`in_background`) takes its turn,
# leaves some for people, and gives up with `Wait` when its turn is too far
# off, to be carried on later. When the site refuses, everything in the
# background stops asking until a hold is over, longer each time.
class Pace
  extend T::Sig

  # Not now: carry on at `at`.
  class Wait < StandardError
    extend T::Sig

    sig { returns(ActiveSupport::TimeWithZone) }
    attr_reader :at

    sig { params(site: String, at: ActiveSupport::TimeWithZone).void }
    def initialize(site, at)
      @at = at
      super("#{site} is to be left alone until #{at.iso8601}")
    end
  end

  # `most` can go at once, and `per_minute` comes back. The two together are
  # the most that's ever asked in a minute.
  class Rule < T::Struct
    const :site, String
    const :most, Integer
    const :per_minute, Float
    # Left for whoever's waiting on a page.
    const :for_people, Integer
    # After a first refusal, a second within two days, and so on.
    const :holds, T::Array[ActiveSupport::Duration]
    # Whether somebody waiting is held to it as well.
    const :strict, T::Boolean
  end

  HOLDS_FORGOTTEN = T.let(2.days, ActiveSupport::Duration)
  PATIENCE = 30
  # As long as somebody can be left waiting on a page.
  PEOPLES_PATIENCE = 12

  # Ten a minute is what Wikimedia allows a client that doesn't say how to
  # reach whoever runs it, over all of its sites.
  # https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits
  WIKIMEDIA = Rule.new(site: "Wikimedia", most: 5, per_minute: 5.0, for_people: 3, holds: [ 2.minutes, 15.minutes, 1.hour ], strict: true)
  # yt-dlp's wiki puts a guest's limit at about a thousand pages an hour.
  # Half that, for everything Stream does there.
  # https://github.com/yt-dlp/yt-dlp/wiki/Extractors
  YOUTUBE = Rule.new(site: "YouTube", most: 80, per_minute: 8.0, for_people: 15, holds: [ 1.hour, 6.hours, 24.hours ], strict: false)

  sig { returns(Pace) }
  def self.wikimedia = new(WIKIMEDIA)

  sig { returns(Pace) }
  def self.youtube = new(YOUTUBE)

  # Nobody is waiting on what's asked in this block.
  sig do
    type_parameters(:R).params(patience: Integer, block: T.proc.returns(T.type_parameter(:R))).returns(T.type_parameter(:R))
  end
  def self.in_background(patience: PATIENCE, &block)
    was = ActiveSupport::IsolatedExecutionState[:pace_patience]
    ActiveSupport::IsolatedExecutionState[:pace_patience] = patience
    block.call
  ensure
    ActiveSupport::IsolatedExecutionState[:pace_patience] = was
  end

  sig { returns(T.nilable(Integer)) }
  def self.background = ActiveSupport::IsolatedExecutionState[:pace_patience]

  sig { params(rule: Rule).void }
  def initialize(rule)
    @rule = rule
  end

  # Before asking for something about as big as `cost` pages.
  sig { params(cost: Float).void }
  def spend(cost = 1.0)
    background = self.class.background
    seconds = background || @rule.strict ? turn(cost, background) : charge(cost)
    pause(seconds) if seconds.positive?
  end

  # It said no. In the background that ends the work until the hold is over.
  sig { params(said: String, retry_after: T.nilable(Integer)).void }
  def refused(said, retry_after: nil)
    held = locked do |row|
      # Several asked at once are one refusal.
      unless held?(row)
        row.refusals = row.refused_at && T.must(row.refused_at) > HOLDS_FORGOTTEN.ago ? row.refusals + 1 : 1
        hold = [ T.must(@rule.holds[[ row.refusals, @rule.holds.size ].min - 1]), retry_after.to_i.clamp(0, 1.day.to_i).seconds ].max
        row.assign_attributes(held_until: hold.from_now, refused_at: Time.current, said: said.truncate(250))
        row.save!
        Activity.record(source: "pace", event: "pace.held", severity: Activity::Severity::Warn,
          summary: "#{@rule.site} asked Stream to slow down, so what Stream does there by itself waits until #{T.must(row.held_until).in_time_zone(AppSetting.current.zone).strftime("%-I:%M %p")}: #{said.truncate(150)}")
      end
      T.must(row.held_until)
    end
    raise Wait.new(@rule.site, held) if self.class.background
  end

  # When it may be asked again, if it's refusing.
  sig { returns(T.nilable(ActiveSupport::TimeWithZone)) }
  def held_until = OutsideLimit.where(name: @rule.site, held_until: Time.current..).pick(:held_until)

  private

  # Seconds until this one's turn, which is taken.
  sig { params(cost: Float, background: T.nilable(Integer)).returns(Float) }
  def turn(cost, background)
    locked do |row|
      raise Wait.new(@rule.site, T.must(row.held_until)) if held?(row)

      # Bigger than there's ever room for goes when it's full.
      kept = background ? @rule.for_people : 0
      short = [ cost, @rule.most - kept ].min.to_f + kept - row.tokens
      seconds = [ short, 0.0 ].max * 60 / @rule.per_minute
      raise Wait.new(@rule.site, seconds.seconds.from_now) if seconds > (background || PEOPLES_PATIENCE)

      row.update!(tokens: row.tokens - cost)
      seconds
    end
  end

  # Somebody is waiting: asked at once, and counted.
  sig { params(cost: Float).returns(Float) }
  def charge(cost)
    locked { |row| row.update!(tokens: [ row.tokens - cost, -@rule.most.to_f ].max) }
    0.0
  end

  sig { params(row: OutsideLimit).returns(T::Boolean) }
  def held?(row) = row.held_until.present? && T.must(row.held_until).future?

  sig do
    type_parameters(:R).params(block: T.proc.params(row: OutsideLimit).returns(T.type_parameter(:R))).returns(T.type_parameter(:R))
  end
  def locked(&block)
    OutsideLimit.create_with(tokens: @rule.most, refilled_at: Time.current).create_or_find_by!(name: @rule.site) unless OutsideLimit.exists?(name: @rule.site)
    OutsideLimit.transaction do
      row = OutsideLimit.lock.find_by!(name: @rule.site)
      now = Time.current
      row.assign_attributes(tokens: [ row.tokens + (now - row.refilled_at) * @rule.per_minute / 60, @rule.most.to_f ].min, refilled_at: now)
      block.call(row)
    end
  end

  sig { params(seconds: Float).void }
  def pause(seconds) = sleep(seconds)
end

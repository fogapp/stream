# typed: strict
# frozen_string_literal: true

module Creators
  # What's looked at next, for every creator there is (PROPOSAL §5.6). One
  # thing at a time for the whole server: a scan somebody asked for, then,
  # while they're automatic, one that's begun or due, then the channels due
  # a look. It stops when Pace says so and is carried on by the next round,
  # so there's never a backlog to work off, only what's most overdue.
  class Rounds
    extend T::Sig

    # A round's length: the next is five minutes after this one began.
    LONG = T.let(4.minutes, ActiveSupport::Duration)
    # Before one that broke is tried again.
    AFTER_TROUBLE = T.let(1.day, ActiveSupport::Duration)

    sig { void }
    def initialize
      # Once each in a round, whatever comes of it.
      @seen = T.let([], T::Array[String])
    end

    sig { void }
    def call
      ends = LONG.from_now
      while Time.current < ends
        creator, scan = pick
        return if creator.nil?

        @seen << creator.id
        scan ? self.scan(creator) : check(creator)
      end
    rescue Pace::Wait
      nil
    end

    private

    sig { returns([ T.nilable(Creator), T::Boolean ]) }
    def pick
      known = Creator.unscoped.where.not(identified_at: nil).where.not(id: @seen)
      asked = known.where.not(scan_asked_at: nil).order(:scan_asked_at).first
      return [ asked, true ] if asked
      return [ nil, false ] unless Scan.automatic?

      due = known.where.not(scan_started_at: nil).order(:scan_started_at).first ||
            known.where(scan_next_at: [ nil, ..Time.current ]).order(Arel.sql("scan_next_at NULLS FIRST")).first
      return [ due, true ] if due

      [ known.where(check_next_at: [ nil, ..Time.current ]).order(Arel.sql("check_next_at NULLS FIRST")).first, false ]
    end

    sig { params(creator: Creator).void }
    def scan(creator)
      first = creator.discovered_at.nil?
      began = creator.scan_started_at || Time.current
      Pace.in_background { Discovery.new(creator).call }
      tell_of(creator, began) unless first
      FetchForCreatorJob.perform_later(creator.id)
      # What was in the library before it was known to be theirs.
      CompareCreatorVideosJob.soon(creator.id)
      ListenForCreatorJob.perform_later(creator.id) if Think::Models.configured?
    rescue Pace::Wait
      # What's been found so far needn't wait for the rest.
      FetchForCreatorJob.perform_later(creator.id)
      raise
    rescue StandardError
      # Not the same trouble every five minutes.
      creator.update_columns(scan_asked_at: nil, scan_started_at: nil, scan_done: [], scan_next_at: AFTER_TROUBLE.from_now) # rubocop:disable Rails/SkipsModelValidations
      raise
    end

    sig { params(creator: Creator).void }
    def check(creator)
      Pace.in_background { Discovery.new(creator).check }
      FetchForCreatorJob.perform_later(creator.id)
    rescue Pace::Wait
      raise
    rescue StandardError
      creator.update_columns(check_next_at: AFTER_TROUBLE.from_now) # rubocop:disable Rails/SkipsModelValidations
      raise
    end

    # A channel of theirs that's turned up since: whether to include it is an
    # admin's to say. Not one they were only a guest on.
    sig { params(creator: Creator, since: ActiveSupport::TimeWithZone).void }
    def tell_of(creator, since)
      channels = CreatorChannel.unscoped.where(creator_id: creator.id, created_at: since.., rule: CreatorChannel::Rule::Ask.serialize,
        role: [ Role::Official, Role::Clips, Role::FullStream ].map(&:serialize)).order(score: :desc).to_a
      return if channels.empty?

      named = channels.first(2).map(&:title)
      named << "#{channels.size - 2} more" if channels.size > 2
      Notifier.notify(users: User.where(household_id: creator.household_id).select(&:admin?), kind: "creator_channels",
        title: "#{channels.one? ? "A new channel" : "New channels"} for #{creator.name}: #{named.to_sentence}",
        path: "/creator/#{creator.id}?tab=channels", dedupe_key: "creator_channel:#{T.must(channels.first).id}")
    end
  end
end

# typed: strict
# frozen_string_literal: true

module Creators
  # Where discovery writes down what it came across (PROPOSAL §5.6), before
  # anything is judged: channels, and videos on them. A search, a feed and
  # a listing each know something the others don't, so what one leaves out
  # never blanks what another said.
  class Shelf
    extend T::Sig

    class Seen < T::Struct
      const :youtube_id, String
      const :title, String
      const :description, T.nilable(String), default: nil
      const :duration, T.nilable(Float), default: nil
      const :views, T.nilable(Integer), default: nil
      const :published_at, T.nilable(Time), default: nil
      # The feed gives the minute; a listing only "3 weeks ago".
      const :exact, T::Boolean, default: false
      const :short, T.nilable(T::Boolean), default: nil
    end

    # Enough to read links and names from.
    MOST_DESCRIPTION = 3000

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
      @channels = T.let(creator.channels.index_by(&:youtube_id), T::Hash[String, CreatorChannel])
    end

    sig { returns(T::Array[CreatorChannel]) }
    def channels = @channels.values

    sig { params(youtube_id: String, title: String, known: T.untyped).returns(CreatorChannel) }
    def channel(youtube_id, title, **known)
      row = @channels[youtube_id] ||= @creator.channels.new(household_id: @creator.household_id, youtube_id: youtube_id, title: title)
      row.assign_attributes(title: title, **known.compact)
      row.save! if row.changed?
      row
    end

    sig { params(channel: CreatorChannel, seen: T::Array[Seen]).void }
    def put(channel, seen)
      rows = seen.uniq(&:youtube_id)
      return if rows.empty?

      known = @creator.videos.where(youtube_id: rows.map(&:youtube_id)).index_by(&:youtube_id)
      now = Time.current
      CreatorVideo.upsert_all(rows.map { |video| merged(video, known[video.youtube_id], channel, now) }, unique_by: %i[creator_id youtube_id]) # rubocop:disable Rails/SkipsModelValidations
      newest = rows.filter_map(&:published_at).max
      channel.update!(last_upload_at: newest) if newest && newest.to_f > channel.last_upload_at.to_f
    end

    private

    sig { params(video: Seen, was: T.nilable(CreatorVideo), channel: CreatorChannel, now: ActiveSupport::TimeWithZone).returns(T::Hash[Symbol, T.untyped]) }
    def merged(video, was, channel, now)
      {
        creator_id: @creator.id, household_id: @creator.household_id, creator_channel_id: channel.id, youtube_id: video.youtube_id,
        title: video.title.squish.truncate(300), description: longest(video.description, was&.description), duration: video.duration || was&.duration,
        views: [ video.views, was&.views ].compact.max, published_at: video.exact ? video.published_at : (was&.published_at || video.published_at),
        short: video.short.nil? ? was&.short || false : video.short, created_at: was&.created_at || now, updated_at: now
      }
    end

    # A search gives a line of it, the feed all of it.
    sig { params(one: T.nilable(String), other: T.nilable(String)).returns(T.nilable(String)) }
    def longest(one, other) = [ one, other ].compact.max_by(&:length)&.first(MOST_DESCRIPTION)
  end
end

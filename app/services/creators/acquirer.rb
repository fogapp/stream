# typed: strict
# frozen_string_literal: true

module Creators
  # Decides what's downloaded for a creator (PROPOSAL §5.6): what someone
  # picked, then what's new on the channels they include. Only a video the
  # evidence is sure of comes by itself, and never a full stream, whatever
  # channel it's on. A channel the household already follows is left to its
  # own rules. What doesn't fit the budget waits, and the page says so.
  class Acquirer
    extend T::Sig

    # How far back an included channel goes.
    SINCE = T.let({ "new" => 0.days, "month" => 30.days, "year" => 365.days, "all" => nil }.freeze, T::Hash[String, T.nilable(ActiveSupport::Duration)])

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
      @budget = T.let(Budget.new(creator), Budget)
    end

    sig { params(choice: String).returns(T.nilable(ActiveSupport::TimeWithZone)) }
    def self.since(choice)
      ago = SINCE.fetch(choice)
      ago ? ago.ago : Time.zone.at(0)
    end

    # How many were queued.
    sig { returns(Integer) }
    def call
      tracker = Youtube::Tracker.new(T.must(@creator.household))
      Verdicts.new(@creator).sweep
      @budget.trim
      picked.order(:picked_at).to_a.count { |video| fetch(tracker, video, by_hand: true) } + fetch_new(tracker)
    rescue Youtube::Tracker::NoDownloadFolder
      0
    end

    # Picked, and not on its way yet.
    sig { returns(T.untyped) }
    def picked = @creator.videos.where.not(picked_at: nil)

    # What comes by itself.
    sig { returns(T.untyped) }
    def automatic
      due = candidates.where(creator_channel_id: @creator.channels.where(rule: CreatorChannel::Rule::Get.serialize).select(:id))
        .where("COALESCE(creator_videos.published_at, creator_videos.created_at) >= " \
               "COALESCE((SELECT get_since FROM creator_channels c WHERE c.id = creator_videos.creator_channel_id), ?)", @creator.created_at)
      without_second_cuts(due)
    end

    # What including these channels would fetch, for each way of doing it.
    sig { params(channel_ids: T::Array[String]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
    def choices(channel_ids)
      found = candidates.where(creator_channel_id: channel_ids)
      SINCE.keys.map do |choice|
        videos = without_second_cuts(found.where("COALESCE(creator_videos.published_at, creator_videos.created_at) >= ?", self.class.since(choice)))
        { since: choice, videos: videos.count, bytes: @budget.bytes_of(videos) }
      end
    end

    # A channel no longer included: what it had queued doesn't come.
    sig { params(channel_ids: T::Array[String]).void }
    def call_off(channel_ids)
      YoutubeDownload.unscoped.where(creator_id: @creator.id, by_hand: false, state: YoutubeDownload::State::Queued.serialize,
        youtube_id: @creator.videos.where(creator_channel_id: channel_ids).select(:youtube_id)).delete_all
    end

    # Changed their mind before it started.
    sig { params(ids: T::Array[String]).void }
    def unpick(ids)
      videos = @creator.videos.where(id: ids)
      YoutubeDownload.unscoped.where(creator_id: @creator.id, state: YoutubeDownload::State::Queued.serialize, youtube_id: videos.select(:youtube_id)).delete_all
      videos.update_all(picked_at: nil) # rubocop:disable Rails/SkipsModelValidations
    end

    private

    # Sure, not a stream, of a known length, and nowhere in Stream yet. A
    # length is what tells a stream from a video, so without one it waits
    # for the channel's next listing.
    sig { returns(T.untyped) }
    def candidates
      sized = @creator.videos.where(short: false).where.not(duration: nil)
      sized = sized.or(@creator.videos.where(short: true)) if @creator.get_shorts
      household = @creator.household_id
      sized.merge(CreatorVideo.unscoped.where(ignored: false, hidden_by: nil, picked_at: nil, role: Results::IN_IT, score: Evidence::SURE..))
        .where.not(youtube_id: Video.unscoped.where(household_id: household).where.not(youtube_id: nil).select(:youtube_id))
        .where.not(youtube_id: YoutubeDownload.unscoped.where(household_id: household).select(:youtube_id))
        .where.not(creator_channel_id: followed)
    end

    # One cut of a moment is enough, unless someone picks another.
    sig { params(videos: T.untyped).returns(T.untyped) }
    def without_second_cuts(videos) = videos.where.not(id: Moments.new(@creator).unneeded(videos))

    sig { returns(T.untyped) }
    def followed
      @creator.channels.where(youtube_id: Channel.unscoped.where(household_id: @creator.household_id, tracked: true).where.not(youtube_id: nil).select(:youtube_id)).select(:id)
    end

    # The newest first, until one doesn't fit.
    sig { params(tracker: Youtube::Tracker).returns(Integer) }
    def fetch_new(tracker)
      automatic.order(Arel.sql("creator_videos.published_at DESC NULLS LAST")).to_a.take_while { |video| fetch(tracker, video, by_hand: false) }.size
    end

    sig { params(tracker: Youtube::Tracker, video: CreatorVideo, by_hand: T::Boolean).returns(T::Boolean) }
    def fetch(tracker, video, by_hand:)
      return false unless @budget.make_room(@budget.estimate(video.duration))

      tracker.fetch_for(@creator, T.must(video.creator_channel), video, by_hand: by_hand)
      video.update!(picked_at: nil) if by_hand
      true
    end
  end
end

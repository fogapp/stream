# typed: strict
# frozen_string_literal: true

module Creators
  # The disk a creator's downloads may take (PROPOSAL §5.6). When a new one
  # doesn't fit, the ones watched longest ago make room. One nobody has
  # finished, one someone is partway through and one marked to keep never
  # do, and neither does a file Stream didn't fetch for this creator.
  class Budget
    extend T::Sig

    # As the page counts them.
    GIGABYTE = 1_073_741_824
    # Bytes a second of 1080p H.264 and AAC from YouTube, until this
    # household's own downloads say better.
    USUAL_RATE = 330_000
    # Downloads to learn that from before believing it.
    ENOUGH = 5
    SHORT_SECONDS = 60.0

    COMING = T.let([ YoutubeDownload::State::Queued.serialize, YoutubeDownload::State::Downloading.serialize ].freeze, T::Array[String])

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
    end

    sig { returns(Integer) }
    def limit = @creator.disk_budget_gb * GIGABYTE

    sig { returns(Integer) }
    def used = done.sum(:bytes).to_i

    # What's queued already, going by how long it is.
    sig { returns(Integer) }
    def coming
      ids = downloads.where(state: COMING).pluck(:youtube_id)
      bytes_of(@creator.videos.where(youtube_id: ids))
    end

    sig { params(seconds: T.nilable(Float)).returns(Integer) }
    def estimate(seconds) = ((seconds || SHORT_SECONDS) * rate).round

    sig { params(videos: T.untyped).returns(Integer) }
    def bytes_of(videos) = (videos.reorder(nil).sum(Arel.sql("COALESCE(creator_videos.duration, #{SHORT_SECONDS})")).to_f * rate).round

    # Makes sure there's room for this much more, or answers that there
    # isn't, having deleted nothing for it.
    sig { params(bytes: Integer).returns(T::Boolean) }
    def make_room(bytes)
      over = used + coming + bytes - limit
      return true if over <= 0

      watched = removable
      return false if watched.sum { |row| row.bytes.to_i } < over

      free(watched, over)
      true
    end

    # Someone lowered the budget: what's been watched goes until it fits,
    # as far as that gets.
    sig { void }
    def trim
      over = used - limit
      free(removable, over) if over.positive?
    end

    private

    sig { returns(T.untyped) }
    def downloads = YoutubeDownload.unscoped.where(creator_id: @creator.id, source: YoutubeDownload::Source::Creator.serialize)

    sig { returns(T.untyped) }
    def done = downloads.where(state: YoutubeDownload::State::Done.serialize)

    sig { params(rows: T::Array[YoutubeDownload], bytes: Integer).void }
    def free(rows, bytes)
      gone = rows.take_while do |row|
        next false unless bytes.positive?

        bytes -= row.bytes.to_i if Youtube::Removal.call(row)
        true
      end
      Youtube::Removal.rescan(gone)
      return if gone.empty?

      Activity.record(source: "creators", event: "creator.made_room", subject: @creator, household_id: @creator.household_id,
        summary: "Deleted #{gone.size} watched #{"video".pluralize(gone.size)} of #{@creator.name}'s to make room: #{gone.first(3).filter_map(&:title).join(", ")}")
    end

    # Watched to the end by somebody and not half-watched by anybody, the
    # one finished longest ago first.
    sig { returns(T::Array[YoutubeDownload]) }
    def removable
      rows = done.where(kept: false).to_a
      videos = Video.unscoped.where(household_id: @creator.household_id, youtube_id: rows.map(&:youtube_id)).pluck(:youtube_id, :id).to_h
      states = WatchState.where(playable_type: "Video", playable_id: videos.values)
      finished = states.where.not(completed_at: nil).group(:playable_id).maximum(:completed_at)
      busy = states.in_progress.pluck(:playable_id).to_set
      rows.select { |row| (id = videos[row.youtube_id]) && finished.key?(id) && !busy.include?(id) }.sort_by { |row| finished.fetch(videos[row.youtube_id]) }
    end

    sig { returns(Float) }
    def rate
      @rate ||= T.let(measured || USUAL_RATE.to_f, T.nilable(Float))
    end

    sig { returns(T.nilable(Float)) }
    def measured
      known = CreatorVideo.unscoped.joins("JOIN youtube_downloads d ON d.youtube_id = creator_videos.youtube_id AND d.household_id = creator_videos.household_id")
        .where(household_id: @creator.household_id, duration: 1..).where("d.state = 'done' AND d.bytes > 0")
      count, bytes, seconds = known.pick(Arel.sql("COUNT(*)"), Arel.sql("SUM(d.bytes)"), Arel.sql("SUM(creator_videos.duration)"))
      count.to_i >= ENOUGH ? bytes.to_f / seconds.to_f : nil
    end
  end
end

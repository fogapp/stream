# typed: strict
# frozen_string_literal: true

module Youtube
  # A channel's keep-last rule (PROPOSAL §5.4): Stream's own downloads
  # beyond the newest N are deleted — never a file Stream didn't fetch,
  # never one someone marked to keep, never one someone is partway through,
  # never outside the download folder. A kept download doesn't count
  # towards the N: the channel keeps its newest N besides. Nor does one
  # found for a creator, whose own budget decides (PROPOSAL §5.6).
  class Retention
    extend T::Sig

    sig { params(channel: Channel).void }
    def initialize(channel)
      @channel = channel
    end

    sig { void }
    def call
      keep = @channel.keep_last
      return if keep.nil?

      done = @channel.youtube_downloads.where(state: YoutubeDownload::State::Done.serialize, kept: false)
        .where.not(source: YoutubeDownload::Source::Creator.serialize).to_a
      dates = Video.unscoped.where(channel_id: @channel.id, youtube_id: done.map(&:youtube_id)).pluck(:youtube_id, :upload_date).to_h
      ordered = done.sort_by { |row| [ dates[row.youtube_id] || Date.new(1970), row.created_at ] }.reverse
      Removal.rescan(ordered.drop(keep).select { |row| !being_watched?(row) && Removal.call(row) })
    end

    private

    sig { params(row: YoutubeDownload).returns(T::Boolean) }
    def being_watched?(row)
      video = Video.unscoped.find_by(channel_id: @channel.id, youtube_id: row.youtube_id)
      return false if video.nil?

      WatchState.in_progress.exists?(playable: video)
    end
  end
end

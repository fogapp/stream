# typed: strict
# frozen_string_literal: true

# What was found for a creator (PROPOSAL §5.6): channel cards and video
# tiles, none of them necessarily in the library.
module CreatorResultSerializer
  extend T::Sig

  # Pictures on a channel's card.
  RECENT = 4

  sig { params(creator: Creator, channels: T::Array[CreatorChannel]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
  def self.channels_json(creator, channels)
    counts = creator.videos.where(score: Creators::Evidence::UNSURE..).group(:creator_channel_id).count
    recent = recent_videos(channels)
    followed = Channel.where(youtube_id: channels.map(&:youtube_id)).pluck(:youtube_id, :id, :tracked).to_h { |youtube_id, id, tracked| [ youtube_id, { id: id, tracked: tracked } ] }
    channels.map do |channel|
      here = followed[channel.youtube_id]
      {
        id: channel.id, youtube_id: channel.youtube_id, title: channel.title, handle: channel.handle, avatar_url: channel.avatar_url, subscribers: channel.subscribers,
        url: Youtube::Urls.channel_url(channel.youtube_id), role: channel.role_enum.serialize, rule: channel.rule_enum.serialize, reasons: channel.reasons, preferred: channel.preferred,
        last_upload_at: channel.last_upload_at, video_count: counts.fetch(channel.id, 0), recent: recent.fetch(channel.id, []), check_error: channel.check_error,
        # In the library already, and whether it's followed there.
        channel_id: here&.fetch(:id), followed: here ? here.fetch(:tracked) : false
      }
    end
  end

  sig { params(creator: Creator, videos: T::Array[CreatorVideo]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
  def self.videos_json(creator, videos)
    here = Video.where(youtube_id: videos.map(&:youtube_id)).pluck(:youtube_id, :id).to_h
    seen_at = creator.seen_at
    budget = Creators::Budget.new(creator)
    verdicts = CreatorVerdict.where(creator_id: creator.id, youtube_id: videos.map(&:youtube_id)).pluck(:youtube_id, :reason).to_h
    downloads = YoutubeDownload.where(youtube_id: videos.map(&:youtube_id)).index_by(&:youtube_id)
    cuts = other_cuts(creator, videos)
    videos.map do |video|
      channel = T.must(video.creator_channel)
      {
        id: video.id, youtube_id: video.youtube_id, title: video.title, duration: video.duration, views: video.views, published_at: video.published_at, short: video.short,
        url: Youtube::Urls.video_url(video.youtube_id), role: video.role_enum.serialize, score: video.score, reasons: video.reasons, ignored: video.ignored,
        hidden_by: video.hidden_by, verdict: verdicts[video.youtube_id],
        unsure: video.score.between?(Creators::Evidence::UNSURE, Creators::Evidence::SURE - 0.001) || (video.taste_score || 1.0).between?(0.35, 0.65),
        judged: !video.score.between?(Creators::Evidence::UNSURE, Creators::Evidence::SURE) || video.model_asked_at.present?,
        new: seen_at.present? && video.created_at > seen_at, channel: { id: channel.id, title: channel.title, ignored: channel.rule_enum == CreatorChannel::Rule::Ignore },
        moment: cuts[video.id], stream_on: video.stream_on, video_id: here[video.youtube_id], bytes: budget.estimate(video.duration),
        download: download(video, downloads[video.youtube_id]), download_error: downloads[video.youtube_id]&.last_error
      }
    end
  end

  # Other channels' cuts of the same moment, and whether that's been heard
  # or only read in their titles.
  sig { params(creator: Creator, videos: T::Array[CreatorVideo]).returns(T::Hash[String, T::Hash[Symbol, T.untyped]]) }
  def self.other_cuts(creator, videos)
    same = creator.videos.offered.where(moment: videos.filter_map(&:moment).uniq).includes(:creator_channel).to_a.group_by(&:moment)
    videos.each_with_object({}) do |video, found|
      others = same.fetch(video.moment, []).reject { |other| other.id == video.id }
      next if video.moment.nil? || others.empty?

      found[video.id] = {
        heard: video.moment_by == Creators::Moments::SOUND,
        others: others.sort_by { |other| Creators::Moments.rank(other) }.map do |other|
          { id: other.id, title: other.title, channel: T.must(other.creator_channel).title, url: Youtube::Urls.video_url(other.youtube_id), duration: other.duration }
        end
      }
    end
  end
  private_class_method :other_cuts

  # "waiting" is picked, and not queued yet: for room, or for its turn.
  sig { params(video: CreatorVideo, row: T.nilable(YoutubeDownload)).returns(T.nilable(String)) }
  def self.download(video, row) = video.picked_at ? "waiting" : row&.state_enum&.serialize
  private_class_method :download

  sig { params(channels: T::Array[CreatorChannel]).returns(T::Hash[String, T::Array[String]]) }
  def self.recent_videos(channels)
    ranked = CreatorVideo.where(creator_channel_id: channels.map(&:id), score: Creators::Evidence::UNSURE..)
      .select("creator_channel_id, youtube_id, published_at, row_number() OVER (PARTITION BY creator_channel_id ORDER BY published_at DESC NULLS LAST) AS place")
    CreatorVideo.unscoped.from(ranked, :creator_videos).where(place: ..RECENT).order(:place).pluck(:creator_channel_id, :youtube_id)
      .group_by(&:first).transform_values { |rows| rows.map(&:last) }
  end
  private_class_method :recent_videos
end

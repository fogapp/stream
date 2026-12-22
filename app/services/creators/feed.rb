# typed: strict
# frozen_string_literal: true

module Creators
  # What there is to watch of a creator (PROPOSAL §5.6): the library's
  # videos they're in, whoever fetched them and whichever channel they're
  # on, as far as the watching profile may see (Viewing::Access).
  module Feed
    extend T::Sig

    # Talk about them isn't them: that's here only if someone picked it.
    ROLES = T.let([ *Results::IN_IT, Results::STREAMS ].freeze, T::Array[String])

    Count = T.type_alias { { videos: Integer, unwatched: Integer, latest: T.nilable(Date) } }
    NONE = T.let({ videos: 0, unwatched: 0, latest: nil }.freeze, Count)

    # Sure enough to call theirs, or chosen by someone.
    sig { params(scope: T.untyped).returns(T.untyped) }
    def self.theirs(scope = CreatorVideo.all)
      offered = scope.offered
      offered.where(role: ROLES, score: Evidence::SURE..).or(offered.where.not(picked_at: nil))
    end

    sig { params(creators: T.untyped, role: String).returns(T.untyped) }
    def self.videos(creators, role: "")
      found = theirs(CreatorVideo.where(creator_id: creators))
      found = found.where(role: role) if Role.try_deserialize(role)
      one_of_each(found, Channels::Catalog.watchable_videos(Video.where(youtube_id: found.select(:youtube_id))))
    end

    # Two cuts whose sound is the same are one thing to watch: the one to
    # keep (Moments.rank), of those this profile may see.
    sig { params(found: T.untyped, videos: T.untyped).returns(T.untyped) }
    def self.one_of_each(found, videos)
      cuts = found.where(moment_by: Moments::SOUND)
      return videos if cuts.none?

      here = videos.where(youtube_id: cuts.select(:youtube_id)).pluck(:youtube_id)
      videos.where.not(youtube_id: Moments.spares(cuts.where(youtube_id: here).includes(:creator_channel).to_a).map(&:youtube_id))
    end

    NEWEST = "videos.upload_date DESC NULLS LAST, videos.created_at DESC, videos.id"

    # Per creator, what this profile could watch, hasn't, and the newest.
    sig { params(profile: Profile, creators: T::Array[Creator]).returns(T::Hash[String, Count]) }
    def self.counts(profile, creators)
      return {} if creators.empty?

      by_creator = theirs(CreatorVideo.where(creator_id: creators.map(&:id))).pluck(:creator_id, :youtube_id).group_by(&:first)
      seen = WatchState.finished(profile, "Video").select(:playable_id)
      watched = Video.where(id: seen).select(:id)
      rows = videos(creators.map(&:id))
        .pluck(:youtube_id, :upload_date, Arel.sql("videos.id IN (#{watched.to_sql})")).index_by(&:first)
      creators.to_h do |creator|
        mine = by_creator.fetch(creator.id, []).filter_map { |_, id| rows[id] }
        [ creator.id, { videos: mine.size, unwatched: mine.count { |row| !row[2] }, latest: mine.filter_map { |row| row[1] }.max } ]
      end
    end

    # How many there are of each kind, for the filters.
    sig { params(creator: Creator).returns(T::Hash[String, Integer]) }
    def self.roles(creator)
      ids = videos([ creator.id ]).pluck(:youtube_id)
      theirs(creator.videos).where(youtube_id: ids).group(:role).count
    end

    # Who the watching profile can come across: someone there's a video of.
    sig { params(scope: T.untyped).returns(T.untyped) }
    def self.watchable(scope = Creator.all)
      videos = Channels::Catalog.watchable_videos(Video.where.not(youtube_id: nil))
      scope.where(id: theirs.where(youtube_id: videos.select(:youtube_id)).select(:creator_id))
    end
  end
end

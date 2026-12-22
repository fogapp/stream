# typed: strict
# frozen_string_literal: true

module Creators
  # What was found for a creator, cut up for their page (PROPOSAL §5.6):
  # the videos they're in, full streams on their own, what's been set
  # aside; and the page's numbers.
  class Results
    extend T::Sig

    STREAMS = T.let(Role::FullStream.serialize, String)
    # In the picture, and as sure as it takes to show without being asked.
    IN_IT = T.let(%w[official clips guest].freeze, T::Array[String])
    MONTHS = 12
    # How far from a coin toss it is, whether it's them or whether it's wanted.
    DOUBT = "LEAST(abs(creator_videos.score - 0.6), abs(COALESCE(creator_videos.taste_score, 1) - 0.5))"
    # Seconds. YouTube's own Shorts run to three minutes.
    LENGTHS = T.let({ "short" => (0...60), "medium" => (60...1200), "long" => (1200...3600), "hour" => (3600..) }.freeze, T::Hash[String, T::Range[Integer]])
    SORTS = T.let({
      "newest" => "creator_videos.published_at DESC NULLS LAST, creator_videos.id", "views" => "creator_videos.views DESC NULLS LAST, creator_videos.id",
      # What saying would teach the most: the least sure, a channel at a time.
      "unsure" => "row_number() OVER (PARTITION BY creator_videos.creator_channel_id ORDER BY #{DOUBT}, creator_videos.published_at DESC NULLS LAST), #{DOUBT}, creator_videos.id"
    }.freeze, T::Hash[String, String])

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
    end

    sig { params(section: String, role: String, length: String, days: T.nilable(Integer), channel_id: T.nilable(String), sort: String).returns(T.untyped) }
    def videos(section: "videos", role: "", length: "", days: nil, channel_id: nil, sort: "newest")
      scope = in_section(section, role)
      scope = scope.where(creator_channel_id: channel_id) if channel_id
      scope = scope.where(published_at: days.days.ago..) if days&.positive?
      scope = at_length(scope, length)
      scope.order(Arel.sql(SORTS.fetch(sort, T.must(SORTS["newest"]))))
    end

    sig { returns(T::Hash[Symbol, T.untyped]) }
    def glance
      shown = in_section("videos", "")
      streams = in_section("streams", "")
      channels = @creator.channels.worth_showing
      {
        subscribers: channels.where(role: Role::Official.serialize).maximum(:subscribers), channels: channels.count, videos: shown.count, streams: streams.count,
        library: Feed.videos([ @creator.id ]).count, downloaded: @creator.downloads.where(state: YoutubeDownload::State::Done.serialize).count,
        aside: @creator.videos.set_aside.count, unjudged: @creator.videos.offered.unsure.where(model_asked_at: nil).count, new: new_count, timeline: timeline
      }
    end

    # What their downloads take, and what's waiting for room.
    sig { returns(T::Hash[Symbol, T.untyped]) }
    def disk
      budget = Budget.new(@creator)
      acquirer = Acquirer.new(@creator)
      {
        used: budget.used, limit: budget.limit, coming: @creator.downloads.where(state: Budget::COMING).count,
        waiting: acquirer.picked.count + acquirer.automatic.count,
        folder: Library.where(kind: Library::Kind::Channels.serialize).where.not(download_root: nil).exists?
      }
    end

    # Found since someone last looked at the page.
    sig { returns(Integer) }
    def new_count = @creator.seen_at ? in_section("videos", "").where("creator_videos.created_at > ?", @creator.seen_at).count : 0

    private

    sig { params(section: String, role: String).returns(T.untyped) }
    def in_section(section, role)
      case section
      when "streams" then @creator.videos.offered.where(role: STREAMS, score: Evidence::UNSURE..)
      when "aside" then @creator.videos.set_aside
      else
        # Talk about them is only ever shown when it's asked for.
        return @creator.videos.offered.where(role: Role::About.serialize) if role == Role::About.serialize

        @creator.videos.offered.where(role: IN_IT.include?(role) ? role : IN_IT, score: Evidence::UNSURE..)
      end
    end

    sig { params(scope: T.untyped, length: String).returns(T.untyped) }
    def at_length(scope, length)
      range = LENGTHS[length]
      return scope if range.nil?
      return scope.where(short: true).or(scope.where(duration: range)) if length == "short"

      scope.where(short: false, duration: range)
    end

    # Videos a month for the last year, by what they are: [oldest … newest].
    sig { returns(T::Hash[String, T::Array[Integer]]) }
    def timeline
      months = (0...MONTHS).map { |ago| ago.months.ago.strftime("%Y-%m") }.reverse
      counts = @creator.videos.offered.where(score: Evidence::UNSURE.., published_at: (MONTHS - 1).months.ago.beginning_of_month..)
        .group(:role, Arel.sql("to_char(published_at, 'YYYY-MM')")).count
      [ *IN_IT, STREAMS ].to_h { |role| [ role, months.map { |month| counts.fetch([ role, month ], 0) } ] }
    end
  end
end

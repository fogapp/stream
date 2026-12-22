# typed: strict
# frozen_string_literal: true

module Creators
  # Looks for a creator across YouTube (PROPOSAL §5.6): their own channels,
  # then a search under each name, then the channels those videos are on —
  # whose feeds say whether they're about the creator — then the back
  # catalogue of the ones that are. Each step is written down as it goes,
  # so the page fills in while it works. `check` is the hourly look at the
  # channels already known, which costs a small request each.
  class Discovery
    extend T::Sig

    # Between requests, so a house full of creators never looks like a
    # flood. Searches are the ones YouTube minds.
    PAUSE = 2
    FEED_PAUSE = 0.3
    # New channels opened in one run; the rest wait for the next.
    MOST_FEEDS = 80
    MOST_LISTINGS = 15
    # And in an hourly check, until they've all been read.
    CATCH_UP = 5
    # How much of a channel's back catalogue to list the first time.
    DEPTH = 200
    RECENT = 30
    # Before a channel that had nothing of theirs is looked at again.
    AGAIN = T.let(30.days, ActiveSupport::Duration)
    # YouTube says it isn't there rather than that it's busy.
    GONE = /404/

    sig { params(creator: Creator, feed: Youtube::Feed).void }
    def initialize(creator, feed: Youtube::Feed.new)
      @creator = creator
      @feed = feed
      @shelf = T.let(Shelf.new(creator), Shelf)
      @problems = T.let({}, T::Hash[String, T::Array[String]])
      @subject = T.let(creator.as_subject, Subject)
    end

    sig { void }
    def call
      first = @creator.discovered_at.nil?
      own_channels
      learn_topics
      search(first)
      follow_links
      profile_channels
      judge
      list_channels
      judge
      ModelJudge.new(@creator).call
      judge
      finish
    end

    # Only what's new on the channels about them.
    sig { void }
    def check
      watched = @creator.channels.select(&:watched?)
      watched.each do |channel|
        fresh = read_feed(channel) or next
        list(channel, RECENT) if fresh
        sleep(FEED_PAUSE)
      end
      judge
      list_channels(CATCH_UP)
      judge
      judge if ModelJudge.new(@creator).call.positive?
    end

    private

    sig { void }
    def judge = Judge.new(@creator.reload).call

    sig { params(who: String, block: T.proc.void).void }
    def attempt(who, &block)
      block.call
    rescue Youtube::YtDlp::Error, UpstreamHttpClient::Error => e
      note(who, e.message)
    end

    # One cause often stops several things; it's told once, with all of them.
    sig { params(who: String, cause: String).void }
    def note(who, cause)
      (@problems[cause] ||= []) << who
    end

    sig { returns(T.nilable(String)) }
    def said
      @problems.to_a.first(2).map do |cause, who|
        names = who.uniq
        listed = names.size > 3 ? "#{names.first(2).join(", ")} and #{names.size - 2} more" : names.to_sentence
        cause.start_with?("couldn't") ? "#{listed} #{cause}." : "#{listed}: #{cause.truncate(120).chomp(".")}."
      end.join(" ").presence
    end

    sig { void }
    def own_channels
      @creator.facts.reload.select { |fact| fact.kind_enum == CreatorFact::Kind::Channel && !fact.hidden }.each do |fact|
        channel = @shelf.channel(fact.key, fact.value, handle: fact.data["handle"], avatar_url: fact.data["avatar_url"], description: fact.data["description"])
        channel.update!(role: Role::Official.serialize)
        read_feed(channel)
        list(channel, channel.listed_at ? RECENT : DEPTH)
      end
    end

    sig { void }
    def learn_topics
      titles = @creator.videos.where(creator_channel_id: own_ids).order(published_at: :desc).limit(100).pluck(:title)
      @creator.update!(topics: Surroundings.new(@creator).words(titles)) if titles.any?
      @subject = @creator.as_subject
    end

    sig { returns(T::Array[String]) }
    def own_ids = @creator.channels.where(role: Role::Official.serialize).pluck(:id)

    # The first time, whatever YouTube thinks fits best as well as what's
    # newest; after that only what's new.
    sig { params(first: T::Boolean).void }
    def search(first)
      @subject.queries.each do |query|
        attempt("Searching for #{query}") do
          Youtube::Search.channels(query).each { |found| found_channel(found) }
          pause
          keep_videos(Youtube::Search.videos(query, newest: true))
          pause
          if first
            keep_videos(Youtube::Search.videos(query))
            pause
          end
        end
      end
    end

    sig { params(found: Youtube::Search::FoundChannel).void }
    def found_channel(found)
      said = "#{found.title}\n#{found.description}"
      return unless known?(found.youtube_id) || @subject.linked?(said) || @subject.named_surely?(said) || @subject.named_likely?(said)

      @shelf.channel(found.youtube_id, found.title, handle: found.handle, description: found.description, subscribers: found.subscribers, avatar_url: found.avatar_url)
    end

    sig { params(youtube_id: String).returns(T::Boolean) }
    def known?(youtube_id) = @shelf.channels.any? { |channel| channel.youtube_id == youtube_id }

    # Only a video that names or links to them is worth opening its channel for.
    sig { params(videos: T::Array[Youtube::Search::FoundVideo]).void }
    def keep_videos(videos)
      videos.group_by(&:channel_id).each_value do |all|
        some = T.must(all.first)
        next unless known?(some.channel_id) || all.any? { |video| Evidence.judge(@subject, item(video)).score >= Judge::WORTH_KEEPING }

        channel = @shelf.channel(some.channel_id, some.channel_title.presence || some.channel_id)
        @shelf.put(channel, all.map do |video|
          Shelf::Seen.new(youtube_id: video.youtube_id, title: video.title, description: video.description, duration: video.duration, views: video.views, published_at: video.published_at)
        end)
      end
    end

    sig { params(video: Youtube::Search::FoundVideo).returns(Evidence::Item) }
    def item(video)
      Evidence::Item.new(title: video.title, channel_id: video.channel_id, channel_title: video.channel_title, description: video.description, duration: video.duration)
    end

    CHANNEL_LINK = %r{youtube\.com/channel/(UC[A-Za-z0-9_-]{22})}

    # Channels their own descriptions send people to: a second channel, or
    # the editor's.
    sig { void }
    def follow_links
      text = @creator.videos.where(creator_channel_id: own_ids).where.not(description: nil).pluck(:description)
      text += @creator.channels.where(id: own_ids).filter_map(&:description)
      text.flat_map { |words| words.scan(CHANNEL_LINK).flatten }.uniq.reject { |id| known?(id) }.first(10).each { |id| @shelf.channel(id, id) }
    end

    # What each channel usually posts, from its feed.
    sig { void }
    def profile_channels
      waiting = @shelf.channels.reject { |channel| channel.rule_enum == CreatorChannel::Rule::Ignore }
        .select { |channel| channel.checked_at.nil? || (channel.role_enum == Role::Unrelated && T.must(channel.checked_at) < AGAIN.ago) }
      waiting.first(MOST_FEEDS).each do |channel|
        read_feed(channel)
        sleep(FEED_PAUSE)
      end
    end

    # Whether the feed had anything not seen before.
    sig { params(channel: CreatorChannel).returns(T::Boolean) }
    def read_feed(channel)
      listing = @feed.read(channel.youtube_id)
      entries = listing.entries
      profile = Evidence.profile(@subject, entries.map { |entry| [ entry.title, entry.description.to_s ] }, about: channel.description.to_s)
      channel.title = listing.title if channel.title == channel.youtube_id
      # A quiet month empties a feed; what it said before still holds.
      channel.assign_attributes(uploads: profile.uploads, linked: profile.linked, named: profile.named) if profile.uploads.positive?
      channel.update!(hosted: profile.hosted, checked_at: Time.current, check_error: nil)
      had = @creator.videos.where(youtube_id: entries.map(&:youtube_id)).count
      @shelf.put(channel, entries.map do |entry|
        Shelf::Seen.new(youtube_id: entry.youtube_id, title: entry.title, description: entry.description, views: entry.views, published_at: entry.published_at,
          exact: true, short: entry.short)
      end)
      had < entries.size
    rescue UpstreamHttpClient::Error => e
      channel.update!(checked_at: Time.current, check_error: e.message.truncate(200))
      note(channel.title, "couldn't be checked") unless GONE.match?(e.message)
      false
    end

    # The back catalogues not read yet, the biggest first.
    sig { params(most: Integer).void }
    def list_channels(most = MOST_LISTINGS)
      about = @creator.channels.reload.select { |channel| channel.listed_at.nil? && channel.watched? }
      about.sort_by { |channel| [ -channel.score.round(1), -channel.subscribers.to_i ] }.first(most).each { |channel| list(channel, DEPTH) }
    end

    # A channel's newest, with their lengths, which the feed leaves out.
    sig { params(channel: CreatorChannel, depth: Integer).void }
    def list(channel, depth)
      attempt(channel.title) do
        %w[videos streams].each do |tab|
          data = tab(channel, tab, depth)
          @shelf.put(channel, Array(data["entries"]).grep(Hash).filter_map { |entry| listed(entry) })
          about_channel(channel, data) if tab == "videos"
          pause
        end
        channel.update!(listed_at: Time.current)
      end
    end

    # A channel of nothing but Shorts has no videos tab; its feed has them.
    sig { params(channel: CreatorChannel, tab: String, depth: Integer).returns(T::Hash[String, T.untyped]) }
    def tab(channel, tab, depth)
      Youtube::YtDlp.tab_listing(channel.youtube_id, tab, [ *Youtube::YtDlp::WITH_DATES, "--playlist-end", depth.to_s ])
    rescue Youtube::YtDlp::Error => e
      raise unless Youtube::YtDlp::MISSING_TAB.match?(e.message)

      {}
    end

    sig { params(entry: T::Hash[String, T.untyped]).returns(T.nilable(Shelf::Seen)) }
    def listed(entry)
      id = entry["id"].to_s
      return nil unless id.match?(Youtube::Urls::VIDEO_ID) && entry["title"].present?
      # Announced, not made yet: it has no length and nothing to fetch.
      return nil if entry["live_status"] == "is_upcoming"

      Shelf::Seen.new(youtube_id: id, title: entry["title"].to_s, duration: entry["duration"]&.to_f, views: entry["view_count"]&.to_i,
        published_at: Youtube::YtDlp.posted_at(entry), short: false)
    end

    sig { params(channel: CreatorChannel, data: T::Hash[String, T.untyped]).void }
    def about_channel(channel, data)
      info = Youtube::Resolver.channel_info(data)
      return if info.nil?

      channel.assign_attributes({ title: info.title, handle: info.handle, description: info.description, avatar_url: info.avatar_url }.compact)
      channel.subscribers ||= Youtube::Search.channels(info.title, limit: 5).find { |found| found.youtube_id == channel.youtube_id }&.subscribers
      channel.save!
    end

    sig { void }
    def finish
      @creator.update!(around: Surroundings.new(@creator).call, discovered_at: Time.current, discover_error: said)
    end

    sig { void }
    def pause = sleep(PAUSE)
  end
end

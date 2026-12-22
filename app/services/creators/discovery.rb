# typed: strict
# frozen_string_literal: true

module Creators
  # Looks for a creator across YouTube (PROPOSAL §5.6): their own channels,
  # then a search under each name, then the channels those videos are on —
  # whose feeds say whether they're about the creator — then the back
  # catalogue of the ones that are. Each step is written down as it goes,
  # so the page fills in while it works — and so one that has to stop
  # (Pace::Wait) goes on from there when it's called again. `check` is the
  # look at the channels already known, which costs a small request each.
  class Discovery
    extend T::Sig

    # How often a channel is looked at: twice for every video it usually
    # posts, within these. One that's fetched from isn't left for days.
    CHECKS = T.let((1.hour..3.days), T::Range[ActiveSupport::Duration])
    FETCHED_FROM = T.let(12.hours, ActiveSupport::Duration)
    ASLEEP = T.let(90.days, ActiveSupport::Duration)
    ASLEEP_CHECK = T.let(7.days, ActiveSupport::Duration)
    AFTER_TROUBLE = T.let(6.hours, ActiveSupport::Duration)
    # Hours between searches of all of YouTube: each that finds nothing new
    # doubles it.
    SEARCHES = T.let((24..168), T::Range[Integer])
    # New channels opened in one run; the rest wait for the next.
    MOST_FEEDS = 80
    MOST_LISTINGS = 15
    # And in a check, until they've all been read.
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
      @creator.update!(scan_started_at: Time.current, scan_done: [], discover_error: nil) if @creator.scan_started_at.nil?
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
    rescue Pace::Wait
      judge
      @creator.update!(discover_error: said) if said
      raise
    end

    # Only what's new on the channels about them.
    sig { void }
    def check
      due = @creator.channels.select { |channel| channel.watched? && (channel.check_next_at.nil? || T.must(channel.check_next_at).past?) }
      due.sort_by { |channel| channel.check_next_at.to_f }.each { |channel| list_new(channel) if read_feed(channel) }
      judge
      list_channels(CATCH_UP)
      judge
      judge if ModelJudge.new(@creator).call.positive?
      @creator.update!(check_next_at: next_check)
    rescue Pace::Wait
      judge
      raise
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
        read_feed(channel) unless this_scan?(channel.checked_at)
        list(channel, channel.listed_at ? RECENT : DEPTH) unless this_scan?(channel.listed_at)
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
          once("channels:#{query}") { Youtube::Search.channels(query).each { |found| found_channel(found) } }
          once("newest:#{query}") { keep_videos(Youtube::Search.videos(query, newest: true)) }
          once("best:#{query}") { keep_videos(Youtube::Search.videos(query)) } if first
        end
      end
    end

    # A search this scan has made already isn't made again when it goes on.
    sig { params(what: String, block: T.proc.void).void }
    def once(what, &block)
      return if @creator.scan_done.include?(what)

      block.call
      @creator.update!(scan_done: @creator.scan_done + [ what ])
    end

    sig { params(time: T.nilable(ActiveSupport::TimeWithZone)).returns(T::Boolean) }
    def this_scan?(time) = !time.nil? && time >= T.must(@creator.scan_started_at)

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
      waiting.first(MOST_FEEDS).each { |channel| read_feed(channel) }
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
      channel.update!(hosted: profile.hosted, checked_at: Time.current, check_error: nil, check_next_at: wait_for(channel, entries.filter_map(&:published_at)))
      had = @creator.videos.where(youtube_id: entries.map(&:youtube_id)).count
      @shelf.put(channel, entries.map do |entry|
        Shelf::Seen.new(youtube_id: entry.youtube_id, title: entry.title, description: entry.description, views: entry.views, published_at: entry.published_at,
          exact: true, short: entry.short)
      end)
      had < entries.size
    rescue UpstreamHttpClient::Error => e
      channel.update!(checked_at: Time.current, check_error: e.message.truncate(200), check_next_at: AFTER_TROUBLE.from_now)
      note(channel.title, "couldn't be checked") unless GONE.match?(e.message)
      false
    end

    # When to look again, going by how often it posts. A little either way,
    # so they don't all come due together.
    sig { params(channel: CreatorChannel, posted: T::Array[Time]).returns(ActiveSupport::TimeWithZone) }
    def wait_for(channel, posted)
      lately = posted.max(5)
      seconds =
        if lately.empty? || T.must(lately.first) < ASLEEP.ago then ASLEEP_CHECK.to_f
        else ((Time.current - T.must(lately.last)) / lately.size / 2).clamp(CHECKS.min.to_f, CHECKS.max.to_f)
        end
      seconds = [ seconds, FETCHED_FROM.to_f ].min if channel.rule_enum == CreatorChannel::Rule::Get
      (seconds * rand(0.85..1.15)).seconds.from_now
    end

    sig { returns(ActiveSupport::TimeWithZone) }
    def next_check
      @creator.channels.reload.select(&:watched?).filter_map(&:check_next_at).min || CHECKS.max.from_now
    end

    # The lengths of what its feed had that's new. One that has to wait is
    # put with the ones not listed yet: the feed won't call them new again.
    sig { params(channel: CreatorChannel).void }
    def list_new(channel)
      list(channel, RECENT)
    rescue Pace::Wait
      channel.update!(listed_at: nil)
      raise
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
      found = @creator.videos.where(created_at: T.must(@creator.scan_started_at).., role: Results::IN_IT).exists?
      every = found ? SEARCHES.min : (@creator.scan_every_hours * 2).clamp(SEARCHES.min, SEARCHES.max)
      @creator.update!(around: Surroundings.new(@creator).call, discovered_at: Time.current, discover_error: said || @creator.discover_error,
        scan_asked_at: nil, scan_started_at: nil, scan_done: [], scan_every_hours: every, scan_next_at: (every * rand(0.9..1.1)).hours.from_now,
        check_next_at: next_check)
    end
  end
end

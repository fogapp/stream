# typed: strict
# frozen_string_literal: true

module Creators
  # Fills in who a creator is (PROPOSAL §5.6): from Wikidata, from their
  # own channels on YouTube, and from the household's web search. Run when
  # one is added and again every so often. Each source writes its own
  # facts and drops the ones it no longer says; one a person corrected,
  # added or hid is never touched. A source that didn't answer leaves what
  # it said before, and the page says which one it was.
  class Identifier
    extend T::Sig

    # Property → where it leads.
    ACCOUNTS = T.let({
      "P5797" => CreatorFact::Platform::Twitch, "P2002" => CreatorFact::Platform::X, "P12361" => CreatorFact::Platform::Bluesky,
      "P7085" => CreatorFact::Platform::Tiktok, "P2003" => CreatorFact::Platform::Instagram, "P3984" => CreatorFact::Platform::Subreddit
    }.freeze, T::Hash[String, CreatorFact::Platform])
    MOST_ALIASES = 15
    MOST_ARTICLES = 10
    FANDOM = /\A(?:([a-z]{2})\.)?([a-z0-9-]{1,60}):(\S{1,120})\z/

    # Whose links are the person's own pages, by host; found on the web
    # only when the account goes by one of their names.
    HOSTS = T.let({
      "twitch.tv" => CreatorFact::Platform::Twitch, "x.com" => CreatorFact::Platform::X, "twitter.com" => CreatorFact::Platform::X,
      "tiktok.com" => CreatorFact::Platform::Tiktok, "instagram.com" => CreatorFact::Platform::Instagram
    }.freeze, T::Hash[String, CreatorFact::Platform])
    # Pages of posts and videos: never something written about them.
    NOT_ARTICLES = /(?:\A|\.)(?:youtube\.com|youtu\.be|twitch\.tv|x\.com|twitter\.com|tiktok\.com|instagram\.com|facebook\.com|reddit\.com|
      fandom\.com|wikipedia\.org|wikidata\.org|spotify\.com|apple\.com|amazon\.[a-z.]+|pinterest\.[a-z.]+|discord\.\w+|last\.fm|linkedin\.com|patreon\.com|threads\.net|
      threads\.com|bsky\.app|imdb\.com|quora\.com|linktr\.ee)\z/x

    # In the order they're asked, each needing what's before it.
    SOURCES = %w[wikidata youtube names web].freeze
    # What sort of person the web should be talking about, when the name
    # alone could be anybody's.
    ONLINE = /\b(?:you\s?tube(?:r|rs)?|twitch|streamers?|streaming|content creators?|podcast(?:er)?|vlogger)\b/i
    # Pages made from numbers rather than written.
    FILLER = /\bnet worth\b|\bbiography, (?:age|wiki)\b/i

    sig { params(creator: Creator, wikidata: Wikidata, wikipedia: Wikipedia, web: T.nilable(WebSearch)).void }
    def initialize(creator, wikidata: Wikidata.new, wikipedia: Wikipedia.new, web: WebSearch.for(T.must(creator.household)))
      @creator = creator
      @wikidata = wikidata
      @wikipedia = wikipedia
      @web = web
      @problems = T.let([], T::Array[String])
    end

    # When to call again for what couldn't be asked yet; nil when it's all
    # been asked. The rest of the page doesn't wait for it.
    sig { returns(T.nilable(ActiveSupport::TimeWithZone)) }
    def call
      asked = @creator.identify_left.presence || SOURCES
      waits = asked.filter_map { |source| ask(source)&.then { |at| [ source, at ] } }.to_h
      @creator.update!(identified_at: Time.current, identify_left: waits.keys, identify_error: @problems.uniq.join(" ").truncate(250).presence)
      SyncArtworkJob.perform_later("Creator", @creator.id)
      waits.values.min
    end

    private

    # When to ask it again, if it has to be left alone for now.
    sig { params(source: String).returns(T.nilable(ActiveSupport::TimeWithZone)) }
    def ask(source)
      case source
      when "wikidata" then from_wikidata
      when "youtube" then from_youtube
      when "names" then count_namesakes
      when "web" then from_web
      end
      nil
    rescue Pace::Wait => e
      e.at
    end

    # A source that fails says so on the page and leaves the rest to go on.
    sig { params(who: String, block: T.proc.void).void }
    def attempt(who, &block)
      block.call
    rescue UpstreamHttpClient::Error, Youtube::YtDlp::Error, Youtube::Urls::Invalid => e
      @problems << "#{who} didn't answer: #{e.message.truncate(80)}."
    end

    sig { void }
    def from_wikidata
      attempt("Wikidata") do
        id = @creator.wikidata_id || @wikidata.by_channels(own_channel_ids).first
        entity = id && @wikidata.entities([ id ]).first
        next if entity.nil?

        read(entity)
      end
    end

    sig { params(entity: Wikidata::Entity).void }
    def read(entity)
      page = "https://www.wikidata.org/wiki/#{entity.id}"
      taken = Creator.unscoped.where(household_id: @creator.household_id, wikidata_id: entity.id).where.not(id: @creator.id).exists?
      @creator.wikidata_id = entity.id unless taken
      labels = @wikidata.labels(%w[P27 P106 P735 P734].flat_map { |property| entity.refs(property) })
      named = ->(property) { entity.refs(property).filter_map { |ref| labels[ref] } }

      full = [ named.call("P735").first, named.call("P734").first ].compact
      full = full.size == 2 ? full.join(" ") : entity.values("P1477").filter_map { |value| value["text"] if value.is_a?(Hash) }.first
      @creator.assign_unlocked({ real_name: full }) if full && !full.casecmp?(@creator.name)

      wiki = entity.wikipedia_title
      attempt("Wikipedia") do
        bio = wiki && @wikipedia.summary(wiki)
        @creator.assign_unlocked({ bio: bio || entity.description }) if bio || @creator.bio.blank?
        @creator.bio_source_url = bio && wiki ? Wikipedia.page_url(wiki) : page unless @creator.locked?(:bio)
      end
      @creator.save!

      facts = Facts.new(@creator, CreatorFact::Source::Wikidata, page)
      [ entity.label, full, *entity.aliases ].compact.uniq(&:downcase).first(MOST_ALIASES).each { |name| facts.put(CreatorFact::Kind::Alias, name.downcase, name) }
      handles = entity.strings(Wikidata::HANDLE)
      entity.channels.each_with_index do |channel, index|
        handle = channel.handle || (handles.first if entity.channels.one?)
        facts.put(CreatorFact::Kind::Channel, channel.youtube_id, channel.title || channel.youtube_id,
          url: Youtube::Urls.channel_url(channel.youtube_id), data: { "handle" => handle && "@#{handle}" }.compact, position: index)
      end
      ACCOUNTS.each { |property, platform| entity.strings(property).each { |name| account(facts, platform, name) } }
      entity.strings("P856").first(3).each { |url| link(facts, CreatorFact::Platform::Website, url, url) }
      link(facts, CreatorFact::Platform::Wikipedia, wiki, Wikipedia.page_url(wiki)) if wiki
      fandom_pages(entity).each { |value, url| link(facts, CreatorFact::Platform::Fandom, value, url) }

      born = entity.born_on
      detail(facts, "Born", born.strftime("%B %-d, %Y")) if born
      detail(facts, "Nationality", named.call("P27").first(3).join(", "))
      detail(facts, "Known as", named.call("P106").first(4).join(", "))
      facts.finish
    end

    # Which of the wikis is about them, not one that mentions them: theirs
    # is named for them.
    sig { params(entity: Wikidata::Entity).returns(T::Array[[ String, String ]]) }
    def fandom_pages(entity)
      names = [ @creator.name, entity.label, *entity.aliases ].compact.map { |name| plain(name) }.reject { |name| name.length < 4 }
      entity.strings("P6262").filter_map do |value|
        language, wiki, article = value.match(FANDOM)&.captures
        next if wiki.nil? || article.nil?

        own = names.any? { |name| plain(wiki).include?(name) }
        [ own ? 0 : 1, "#{wiki} wiki", "https://#{wiki}.fandom.com/#{"#{language}/" if language}wiki/#{ERB::Util.url_encode(article)}" ]
      end.sort_by(&:first).first(3).map { |_, value, url| [ value, url ] }
    end

    sig { void }
    def from_youtube
      facts = Facts.new(@creator, CreatorFact::Source::Youtube, nil)
      own = @creator.facts.where(kind: CreatorFact::Kind::Channel.serialize, hidden: false).to_a
      own.each_with_index do |fact, index|
        attempt("YouTube") do
          info = Youtube::Resolver.resolve(Youtube::Urls::Parsed.new(kind: Youtube::Urls::Kind::Channel, id: fact.key, url: Youtube::Urls.channel_url(fact.key))).channel
          next if info.nil?

          fact.update!(value: fact.edited ? fact.value : info.title, url: Youtube::Urls.channel_url(fact.key),
            data: fact.data.merge({ "handle" => info.handle, "avatar_url" => info.avatar_url, "description" => info.description&.truncate(500) }.compact))
          next unless index.zero?

          @creator.assign_attributes(avatar_url: info.avatar_url, banner_url: info.banner_url)
          @creator.assign_unlocked({ bio: info.description&.truncate(600) }) if @creator.bio.blank?
          @creator.save!
          facts.put(CreatorFact::Kind::Alias, info.title.downcase, info.title) if @creator.wikidata_id.nil?
        end
      end
    end

    sig { void }
    def from_web
      web = @web
      return if web.nil?

      attempt("Web search") do
        name = searched_name
        about = web.search(name)
        written = web.search("#{name} interview") + web.search("#{name} streamer YouTube profile article")
        facts = Facts.new(@creator, CreatorFact::Source::Web, nil)
        (about + written).each { |found| their_page(facts, found) }
        (written + about).select { |found| article?(found) }.uniq(&:host).first(MOST_ARTICLES).each_with_index do |found, index|
          facts.put(CreatorFact::Kind::Article, found.url, found.title, url: found.url, label: found.host, data: { "snippet" => found.snippet },
            position: index)
        end
        facts.finish
      end
    end

    # The name with the real one beside it, when the web knows others by it.
    sig { returns(String) }
    def searched_name
      real = @creator.real_name
      real && !@creator.name.include?(" ") ? "#{@creator.name} #{real}" : @creator.name
    end

    # A result that is one of their accounts: it goes by a name of theirs,
    # and nothing better is known for that platform.
    sig { params(facts: Facts, found: WebSearch::Found).void }
    def their_page(facts, found)
      path = URI.parse(found.url).path.to_s.split("/").reject(&:empty?)
      if found.host == "reddit.com" && path.first == "r" && path.size == 2
        account(facts, CreatorFact::Platform::Subreddit, path[1].to_s) if theirs?(path[1].to_s)
        return
      end
      platform = HOSTS[found.host]
      name = path.first.to_s.delete_prefix("@")
      return if platform.nil? || path.size != 1 || !theirs?(name)
      return if @creator.facts.exists?(kind: CreatorFact::Kind::Link.serialize, platform: platform.serialize)

      account(facts, platform, name)
    end

    sig { params(account: String).returns(T::Boolean) }
    def theirs?(account)
      @their_names ||= T.let((@creator.facts.where(kind: CreatorFact::Kind::Alias.serialize, hidden: false).pluck(:value) + [ @creator.name ])
        .to_set { |name| plain(name) }, T.nilable(T::Set[String]))
      plain(account).length >= 4 && @their_names.include?(plain(account))
    end

    # Written about them: under a name only they have, or one others share
    # beside what they do.
    sig { params(found: WebSearch::Found).returns(T::Boolean) }
    def article?(found)
      return false if NOT_ARTICLES.match?(found.host) || URI.parse(found.url).path.to_s.length < 2 || FILLER.match?(found.title)

      who = (@subject ||= T.let(@creator.as_subject, T.nilable(Subject)))
      who.named_surely?(found.title) || (who.named_maybe?(found.title) && ONLINE.match?("#{found.title} #{found.snippet}"))
    end

    # How many others have each name, once per name. One that couldn't be
    # counted stays uncounted, and is trusted by nobody until it is.
    sig { void }
    def count_namesakes
      waiting = @creator.facts.reload.select { |fact| fact.kind_enum == CreatorFact::Kind::Alias && !fact.hidden && !fact.data.key?("namesakes") }
      attempt("Wikidata") do
        waiting.each do |fact|
          fact.update!(data: fact.data.merge("namesakes" => [ @wikidata.namesakes(fact.value), 1 ].max))
        end
      end
    end

    sig { params(facts: Facts, platform: CreatorFact::Platform, name: String).void }
    def account(facts, platform, name)
      url = platform.url_for(name)
      link(facts, platform, name, url) if url
    end

    sig { params(facts: Facts, platform: CreatorFact::Platform, value: String, url: String).void }
    def link(facts, platform, value, url)
      return unless url.match?(%r{\Ahttps?://}i)

      facts.put(CreatorFact::Kind::Link, "#{platform.serialize}:#{value.downcase}", value, url: url, platform: platform,
        position: T.must(CreatorFact::Platform.values.index(platform)))
    end

    sig { params(facts: Facts, label: String, value: String).void }
    def detail(facts, label, value)
      facts.put(CreatorFact::Kind::Detail, label.parameterize, value, label: label) if value.present?
    end

    sig { returns(T::Array[String]) }
    def own_channel_ids = @creator.facts.where(kind: CreatorFact::Kind::Channel.serialize, hidden: false).pluck(:key)

    sig { params(text: String).returns(String) }
    def plain(text) = text.downcase.gsub(/[^[:alnum:]]/, "")
  end
end

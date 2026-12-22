# typed: strict
# frozen_string_literal: true

module Creators
  # Who someone might mean by a name or a channel link (PROPOSAL §5.6), as
  # cards to pick from. YouTube is asked first and Wikidata about the
  # channels it finds, as well as by name: "Ludwig" alone finds a composer
  # there, but his channel leads to him. A channel nobody on Wikidata
  # claims is a card of its own, so a small creator can be followed too.
  class IdentitySearch
    extend T::Sig

    class Candidate < T::Struct
      const :name, String
      const :description, T.nilable(String)
      const :aliases, T::Array[String], default: []
      const :wikidata_id, T.nilable(String), default: nil
      const :avatar_url, T.nilable(String), default: nil
      const :channels, T::Array[Youtube::Search::FoundChannel], default: []
    end

    class Answer < T::Struct
      const :candidates, T::Array[Candidate]
      # What couldn't be asked, for the page to say.
      const :problems, T::Array[String], default: []
    end

    MOST = 12
    # YouTube makes these for musicians by itself; nobody runs them.
    TOPIC = / - Topic\z/

    sig { params(wikidata: Wikidata).void }
    def initialize(wikidata: Wikidata.new)
      @wikidata = wikidata
      @problems = T.let([], T::Array[String])
    end

    sig { params(text: String).returns(Answer) }
    def call(text)
      link = channel_link(text)
      found = link ? [ link ] : named_channels(text)
      entities = people(link ? nil : text, found)
      claimed = entities.flat_map { |entity| entity.channels.map(&:youtube_id) }.to_set
      by_id = found.index_by(&:youtube_id)

      known = entities.map { |entity| from_entity(entity, by_id) }
      rest = found.reject { |channel| claimed.include?(channel.youtube_id) || TOPIC.match?(channel.title) }.map { |channel| from_channel(channel) }
      Answer.new(candidates: ranked(known + rest, link ? nil : text).first(MOST), problems: @problems)
    end

    private

    # A pasted link is that one channel; anything else is a name.
    sig { params(text: String).returns(T.nilable(Youtube::Search::FoundChannel)) }
    def channel_link(text)
      return nil unless text.match?(%r{\A\s*@[\w.\-]+\s*\z|youtu\.?be}i)

      parsed = Youtube::Urls.parse(text.strip.start_with?("@") ? "youtube.com/#{text.strip}" : text)
      info = Youtube::Resolver.resolve(parsed).channel || raise(Youtube::Urls::Invalid, "That link has no channel")
      Youtube::Search::FoundChannel.new(youtube_id: info.youtube_id, title: info.title, handle: info.handle, description: info.description,
        avatar_url: info.avatar_url)
    end

    sig { params(text: String).returns(T::Array[Youtube::Search::FoundChannel]) }
    def named_channels(text)
      Youtube::Search.channels(text)
    rescue Youtube::YtDlp::Error => e
      @problems << "YouTube couldn't be searched: #{e.message}"
      []
    end

    sig { params(name: T.nilable(String), channels: T::Array[Youtube::Search::FoundChannel]).returns(T::Array[Wikidata::Entity]) }
    def people(name, channels)
      ids = @wikidata.by_channels(channels.map(&:youtube_id)) + (name ? @wikidata.search(name) : [])
      @wikidata.entities(ids).select(&:creator?)
    rescue Wikidata::Error => e
      @problems << "Wikidata couldn't be searched: #{e.message}"
      []
    end

    sig { params(entity: Wikidata::Entity, found: T::Hash[String, Youtube::Search::FoundChannel]).returns(Candidate) }
    def from_entity(entity, found)
      channels = entity.channels.map do |channel|
        found[channel.youtube_id] || Youtube::Search::FoundChannel.new(youtube_id: channel.youtube_id, title: channel.title || channel.youtube_id,
          handle: channel.handle && "@#{channel.handle}")
      end
      Candidate.new(name: entity.label || channels.first&.title || entity.id, description: entity.description, aliases: entity.aliases.first(6),
        wikidata_id: entity.id, avatar_url: channels.filter_map(&:avatar_url).first, channels: channels)
    end

    sig { params(channel: Youtube::Search::FoundChannel).returns(Candidate) }
    def from_channel(channel)
      Candidate.new(name: channel.title, description: channel.description&.truncate(200), avatar_url: channel.avatar_url, channels: [ channel ])
    end

    # Whoever goes by exactly that name first, then by audience.
    sig { params(candidates: T::Array[Candidate], text: T.nilable(String)).returns(T::Array[Candidate]) }
    def ranked(candidates, text)
      wanted = text.to_s.strip.downcase
      candidates.sort_by.with_index do |candidate, index|
        exact = [ candidate.name, *candidate.aliases ].any? { |name| name.downcase == wanted }
        [ exact ? 0 : 1, -candidate.channels.sum { |channel| channel.subscribers.to_i }, index ]
      end
    end
  end
end

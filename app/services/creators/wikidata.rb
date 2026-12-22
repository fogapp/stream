# typed: strict
# frozen_string_literal: true

module Creators
  # Wikidata, the encyclopedia's facts (PROPOSAL §5.6): who a creator is,
  # what else they're called, which channels and accounts are theirs. Open
  # to anyone, so there's nothing to set up.
  class Wikidata
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end

    API = "https://www.wikidata.org/w/api.php"
    ID = /\AQ\d{1,12}\z/
    # Most entities one request may ask for.
    BATCH = 50

    # The same question again within the hour is somebody picking the card
    # they were just shown. How many share a name hardly changes.
    KEPT = T.let(1.hour, ActiveSupport::Duration)
    NAMES_KEPT = T.let(30.days, ActiveSupport::Duration)

    CHANNEL = "P2397"
    HANDLE = "P11245"

    class Channel < T::Struct
      const :youtube_id, String
      const :title, T.nilable(String)
      const :handle, T.nilable(String)
    end

    # One entity, read down to what a creator's page wants.
    class Entity
      extend T::Sig

      sig { params(data: T::Hash[String, T.untyped]).void }
      def initialize(data)
        @data = data
      end

      sig { returns(String) }
      def id = @data["id"].to_s

      sig { returns(T.nilable(String)) }
      def label = text("labels")

      sig { returns(T.nilable(String)) }
      def description = text("descriptions")

      # Names in English, and those marked as the same in every language.
      sig { returns(T::Array[String]) }
      def aliases
        %w[en mul].flat_map { |language| Array(@data.dig("aliases", language)).map { |row| row["value"].to_s } }
          .map(&:squish).reject(&:empty?).uniq { |name| name.downcase }
      end

      # The values of one property that still hold: not struck out, not ended.
      sig { params(property: String).returns(T::Array[T.untyped]) }
      def values(property) = claims(property).filter_map { |claim| claim.dig("mainsnak", "datavalue", "value") }

      sig { params(property: String).returns(T::Array[String]) }
      def strings(property) = values(property).grep(String).map(&:strip).reject(&:empty?).uniq

      # Entities a property points at.
      sig { params(property: String).returns(T::Array[String]) }
      def refs(property) = values(property).filter_map { |value| value["id"] if value.is_a?(Hash) }.uniq

      sig { returns(T::Array[Channel]) }
      def channels
        claims(CHANNEL).filter_map do |claim|
          youtube_id = claim.dig("mainsnak", "datavalue", "value").to_s
          next unless youtube_id.match?(Youtube::Urls::CHANNEL_ID)

          said = ->(property) { claim.dig("qualifiers", property, 0, "datavalue", "value").then { |value| value if value.is_a?(String) } }
          Channel.new(youtube_id: youtube_id, title: said.call("P1810"), handle: said.call(HANDLE))
        end.uniq(&:youtube_id)
      end

      # Someone with an audience online: a channel, or a Twitch account.
      sig { returns(T::Boolean) }
      def creator? = channels.any? || strings(HANDLE).any? || strings("P5797").any?

      # A birth date given to the day; nil for anything vaguer.
      sig { returns(T.nilable(Date)) }
      def born_on
        value = values("P569").find { |candidate| candidate.is_a?(Hash) && candidate["precision"].to_i >= 11 }
        value ? Date.iso8601(value["time"].to_s.delete_prefix("+").first(10)) : nil
      rescue Date::Error
        nil
      end

      sig { returns(T.nilable(String)) }
      def wikipedia_title = @data.dig("sitelinks", "enwiki", "title").presence

      private

      sig { params(field: String).returns(T.nilable(String)) }
      def text(field) = (@data.dig(field, "en", "value") || @data.dig(field, "mul", "value")).to_s.squish.presence

      sig { params(property: String).returns(T::Array[T::Hash[String, T.untyped]]) }
      def claims(property)
        Array(@data.dig("claims", property)).reject { |claim| claim["rank"] == "deprecated" || claim.dig("qualifiers", "P582") }
      end
    end

    sig { override.returns(String) }
    def service_name = "Wikidata"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    sig { override.returns(Integer) }
    def read_timeout = 15

    # Entities called something like this.
    sig { params(name: String, limit: Integer).returns(T::Array[String]) }
    def search(name, limit: 7) = matches(name, limit).map { |row| row["id"].to_s }.grep(ID)

    # Entities that say one of these channels is theirs.
    sig { params(channel_ids: T::Array[String]).returns(T::Array[String]) }
    def by_channels(channel_ids)
      ids = channel_ids.grep(Youtube::Urls::CHANNEL_ID)
      return [] if ids.empty?

      found = ask(action: "query", list: "search", srlimit: BATCH, srsearch: "haswbstatement:#{ids.map { |id| "#{CHANNEL}=#{id}" }.join("|")}")
      Array(found.dig("query", "search")).map { |row| row["title"].to_s }.grep(ID)
    end

    sig { params(ids: T::Array[String]).returns(T::Array[Entity]) }
    def entities(ids)
      wanted = ids.grep(ID).uniq.first(BATCH)
      return [] if wanted.empty?

      found = ask(action: "wbgetentities", ids: wanted.join("|"), props: "labels|descriptions|aliases|claims|sitelinks", languages: "en|mul",
        sitefilter: "enwiki")
      rows = found["entities"].is_a?(Hash) ? found["entities"] : {}
      wanted.filter_map { |id| Entity.new(rows[id]) if rows[id].is_a?(Hash) && !rows[id].key?("missing") }
    end

    # What some entities are called: { "Q30" => "United States" }.
    sig { params(ids: T::Array[String]).returns(T::Hash[String, String]) }
    def labels(ids)
      wanted = ids.grep(ID).uniq.first(BATCH)
      return {} if wanted.empty?

      found = ask(action: "wbgetentities", ids: wanted.join("|"), props: "labels", languages: "en|mul")
      rows = found["entities"].is_a?(Hash) ? found["entities"] : {}
      rows.transform_values { |row| row.is_a?(Hash) ? Entity.new(row).label : nil }.compact
    end

    # How many people and things go by exactly this name (at most 20).
    sig { params(name: String).returns(Integer) }
    def namesakes(name)
      wanted = name.downcase
      matches(name, 20, kept: NAMES_KEPT).count { |row| [ row["label"], *Array(row["aliases"]) ].compact.any? { |called| called.to_s.downcase == wanted } }
    end

    private

    sig { params(name: String, limit: Integer, kept: ActiveSupport::Duration).returns(T::Array[T::Hash[String, T.untyped]]) }
    def matches(name, limit, kept: KEPT)
      Array(ask(kept: kept, action: "wbsearchentities", search: name, language: "en", uselang: "en", limit: limit)["search"]).grep(Hash)
    end

    sig { params(kept: ActiveSupport::Duration, query: T.untyped).returns(T::Hash[String, T.untyped]) }
    def ask(kept: KEPT, **query)
      url = with_query(API, { format: "json", **query })
      Rails.cache.fetch([ "wikidata", Digest::SHA256.hexdigest(url) ], expires_in: kept) do
        Wikimedia.ask(self) { parse_object(http_get(url), strict: true) }
      end
    end
  end
end
